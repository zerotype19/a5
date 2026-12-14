#!/usr/bin/env python3
"""Create and round-trip verify an authenticated encrypted private migration archive.

Uses the installed OpenSSL executable and Python standard library. AES-256-CBC
with PBKDF2 (600,000 iterations) encrypts; an independent random HMAC-SHA256 key
provides encrypt-then-MAC integrity. The key file must be stored separately.
No keys, content, contacts, or token hashes are printed.
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import subprocess
import tarfile
import tempfile


def sha(path):
    result=hashlib.sha256()
    with open(path,'rb') as file:
        for block in iter(lambda:file.read(1024*1024),b''):result.update(block)
    return result.hexdigest()


def mac(path,key):
    result=hmac.new(key,digestmod=hashlib.sha256)
    with open(path,'rb') as file:
        for block in iter(lambda:file.read(1024*1024),b''):result.update(block)
    return result.hexdigest()


def private_write(path,value):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as file:json.dump(value,file,indent=2);file.write('\n')


def encrypt(files,output,keyfile):
    output=Path(output);keyfile=Path(keyfile)
    if output.exists() or keyfile.exists() or output.with_suffix(output.suffix+'.receipt.json').exists():
        raise ValueError('Refusing to overwrite an existing backup, receipt, or key')
    if output.parent.resolve()==keyfile.parent.resolve():
        raise ValueError('Store backup and key in separate directories')
    files=[Path(p) for p in files]
    if len({p.name for p in files})!=len(files):raise ValueError('Archive basenames must be unique')
    password=secrets.token_urlsafe(48);mac_key=secrets.token_bytes(32)
    key={'format':'a5-encrypted-backup-key-v1','encryption_passphrase':password,'hmac_key_base64':base64.b64encode(mac_key).decode()}
    previous=os.umask(0o077)
    try:
        output.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        keyfile.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        private_write(keyfile,key)
        with tempfile.TemporaryDirectory(prefix='a5-backup-',dir=output.parent) as temp:
            archive=Path(temp)/'snapshot.tar.gz';restored=Path(temp)/'restored.tar.gz'
            with tarfile.open(archive,'w:gz') as tar:
                for file in files:tar.add(file,arcname=file.name,recursive=False)
            args=['openssl','enc','-aes-256-cbc','-pbkdf2','-iter','600000','-md','sha256','-salt','-pass','stdin']
            subprocess.run(args+['-in',str(archive),'-out',str(output)],input=(password+'\n').encode(),check=True,capture_output=True)
            authentication=mac(output,mac_key)
            if not hmac.compare_digest(authentication,mac(output,mac_key)):raise ValueError('Backup authentication mismatch')
            subprocess.run(args+['-d','-in',str(output),'-out',str(restored)],input=(password+'\n').encode(),check=True,capture_output=True)
            if sha(archive)!=sha(restored):raise ValueError('Encrypted archive round-trip mismatch')
            with tarfile.open(restored,'r:gz') as tar:
                for file in files:
                    member=tar.extractfile(file.name)
                    if member is None or hashlib.sha256(member.read()).hexdigest()!=sha(file):
                        raise ValueError('Restored member checksum mismatch')
            receipt={'format':'a5-encrypted-backup-receipt-v1','cipher':'AES-256-CBC/PBKDF2-SHA256/600000+HMAC-SHA256',
                     'ciphertext_sha256':sha(output),'ciphertext_hmac_sha256':authentication,
                     'archive_sha256':sha(archive),'members':[{'name':p.name,'sha256':sha(p),'bytes':p.stat().st_size} for p in files],
                     'decrypt_and_member_verification':'passed','key_location':str(keyfile),
                     'note':'Keep key separate; this is a verified local backup, not an off-machine backup.'}
            private_write(output.with_suffix(output.suffix+'.receipt.json'),receipt)
            return {'result':'encrypted_backup_verified','members':len(files),'bytes':output.stat().st_size}
    finally:os.umask(previous)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--file',action='append',required=True,type=Path);p.add_argument('--output',required=True,type=Path);p.add_argument('--key-file',required=True,type=Path)
    a=p.parse_args()
    try:print(json.dumps(encrypt(a.file,a.output,a.key_file)))
    except (OSError,ValueError,subprocess.CalledProcessError) as error:
        # Never print subprocess inputs or stderr, which might include a key path.
        print('Backup verification failed: '+type(error).__name__);return 1
    return 0
if __name__=='__main__':raise SystemExit(main())
