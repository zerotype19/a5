#!/usr/bin/env python3
"""Verify downloaded private photo bytes against Supabase metadata or an R2 manifest.

No network calls or uploads. Generated CLI argument arrays are reviewable plans;
execute through the existing authorized native Wrangler pipeline separately.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
from snapshot_to_d1 import SnapshotError, load_snapshot, write_private


def file_hashes(path):
    sha=hashlib.sha256();md5=hashlib.md5(usedforsecurity=False);size=0
    with path.open('rb') as file:
        for block in iter(lambda:file.read(1024*1024),b''):
            sha.update(block);md5.update(block);size+=len(block)
    return size,sha.hexdigest(),md5.hexdigest()


def safe_file(root,key):
    candidate=root/key
    if candidate.is_symlink() or not candidate.is_file() or not candidate.resolve().is_relative_to(root.resolve()):
        raise SnapshotError('Missing, symlinked or unsafe photo file')
    return candidate


def build(snapshot,root,bucket=None):
    objects=snapshot['storage_objects'];result=[];expected=set()
    for obj in sorted(objects,key=lambda o:(o['bucket_id'],o['name'])):
        if obj['bucket_id']!='lead-uploads':raise SnapshotError('Unexpected storage bucket requires explicit mapping')
        key=obj['name'];expected.add(key)
        file=safe_file(root,key);size,sha,md5=file_hashes(file);metadata=obj.get('metadata') or {}
        if size!=int(metadata['size']) or ('contentLength'in metadata and size!=int(metadata['contentLength'])):
            raise SnapshotError('Photo byte size does not match source metadata')
        etag=str(metadata.get('eTag','')).strip('"')
        if not re.fullmatch('[0-9a-fA-F]{32}',etag):raise SnapshotError('Source ETag is not a single-part MD5; requires separate source-byte verification')
        if etag.lower()!=md5:raise SnapshotError('Downloaded photo differs from source ETag')
        mime=metadata.get('mimetype')
        if mime not in {'image/jpeg','image/png','image/webp'}:raise SnapshotError('Unexpected photo MIME type')
        entry={'source_bucket':obj['bucket_id'],'key':key,'local_file':str(file.resolve()),'size':size,'sha256':sha,
               'source_etag_md5':md5,'source_etag_verified':True,'content_type':mime}
        if bucket:
            entry['upload_args']=['r2','object','put',bucket+'/'+key,'--remote','--file',str(file.resolve()),'--content-type',mime,'--cache-control','private, no-store']
            entry['verification_get_args']=['r2','object','get',bucket+'/'+key,'--remote','--file','<PRIVATE_VERIFICATION_DIRECTORY>/'+key]
        result.append(entry)
    actual={str(p.relative_to(root)) for p in root.rglob('*') if p.is_file()}
    if actual!=expected:raise SnapshotError('Downloaded photo file inventory differs from source objects')
    photo_refs={(p['storage_bucket'],p['storage_path']):p for p in snapshot['tables']['project_photos']}
    for obj in result:
        ref=photo_refs.get((obj['source_bucket'],obj['key']))
        obj['referenced_in_project_photos']=ref is not None
        if ref is None:continue
        if ref['file_size']!=obj['size'] or ref['mime_type']!=obj['content_type']:
            raise SnapshotError('Project photo row disagrees with downloaded bytes or MIME metadata')
    return {'format':'a5-r2-photo-transfer-v1','destination_bucket':bucket,'objects':result,
            'count':len(result),'total_bytes':sum(o['size']for o in result),
            'source_bytes_verified':True,'r2_bytes_verified':False,
            'unreferenced_object_count':sum(not o['referenced_in_project_photos'] for o in result)}


def verify(manifest,root):
    expected=set()
    for item in manifest['objects']:
        expected.add(item['key']);size,sha,_=file_hashes(safe_file(root,item['key']))
        if size!=item['size'] or sha!=item['sha256']:raise SnapshotError('R2 downloaded bytes differ from source')
    actual={str(p.relative_to(root)) for p in root.rglob('*') if p.is_file()}
    if actual!=expected:raise SnapshotError('R2 downloaded file inventory differs from source')
    return {'format':'a5-r2-byte-verification-v1','count':len(expected),'total_bytes':manifest['total_bytes'],
            'r2_bytes_verified':True,'method':'Every downloaded key compared by size and SHA-256 to verified source bytes'}


def main():
    p=argparse.ArgumentParser(description=__doc__);choice=p.add_mutually_exclusive_group(required=True)
    choice.add_argument('--snapshot',type=Path);choice.add_argument('--verify-manifest',type=Path)
    p.add_argument('--files',required=True,type=Path);p.add_argument('--output',required=True,type=Path);p.add_argument('--bucket')
    args=p.parse_args()
    try:
        result=build(load_snapshot(args.snapshot),args.files,args.bucket) if args.snapshot else verify(json.loads(args.verify_manifest.read_text()),args.files)
        write_private(args.output,json.dumps(result,indent=2)+'\n')
        print(json.dumps({key:result[key] for key in ('count','total_bytes','r2_bytes_verified')}))
    except (SnapshotError,OSError,ValueError,KeyError) as exc:
        print('Photo reconciliation failed: '+str(exc));return 1
    return 0
if __name__=='__main__':raise SystemExit(main())
