#!/usr/bin/env python3
"""Authenticate, decrypt, and safely restore an A5 migration backup locally."""
import argparse
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import subprocess
import tempfile
from encrypt_backup import mac, sha


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backup',required=True,type=Path)
    parser.add_argument('--key-file',required=True,type=Path)
    parser.add_argument('--receipt',required=True,type=Path)
    parser.add_argument('--output',required=True,type=Path,help='New private output directory')
    args=parser.parse_args();oldmask=os.umask(0o077)
    try:
        if args.output.exists():raise ValueError('Output already exists')
        key=json.loads(args.key_file.read_text());receipt=json.loads(args.receipt.read_text())
        if not hmac.compare_digest(mac(args.backup,base64.b64decode(key['hmac_key_base64'])),receipt['ciphertext_hmac_sha256']):
            raise ValueError('Backup authentication failed')
        if sha(args.backup)!=receipt['ciphertext_sha256']:raise ValueError('Ciphertext checksum mismatch')
        with tempfile.TemporaryDirectory(prefix='a5-restore-',dir=args.output.parent) as temp:
            archive=Path(temp)/'restored.tar.gz'
            subprocess.run(['openssl','enc','-d','-aes-256-cbc','-pbkdf2','-iter','600000','-md','sha256','-salt','-pass','stdin','-in',str(args.backup),'-out',str(archive)],input=(key['encryption_passphrase']+'\n').encode(),check=True,capture_output=True)
            if sha(archive)!=receipt['archive_sha256']:raise ValueError('Archive checksum mismatch')
            import tarfile
            with tarfile.open(archive,'r:gz') as tar:
                members=tar.getmembers();expected={row['name']:row for row in receipt['members']}
                if len(members)!=len(expected):raise ValueError('Archive member count mismatch')
                for member in members:
                    if not member.isfile() or member.name not in expected or Path(member.name).name!=member.name:
                        raise ValueError('Unexpected archive member')
                    source=tar.extractfile(member)
                    content=source.read() if source else b''
                    if hashlib.sha256(content).hexdigest()!=expected[member.name]['sha256']:raise ValueError('Archive member checksum mismatch')
                args.output.mkdir(mode=0o700)
                for member in members:
                    fd=os.open(args.output/member.name,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
                    with os.fdopen(fd,'wb') as dest,tar.extractfile(member) as src:
                        import shutil
                        shutil.copyfileobj(src,dest)
        print(json.dumps({'result':'authenticated_restore_verified','members':len(receipt['members'])}))
    except (OSError,ValueError,KeyError,subprocess.CalledProcessError):
        print('Backup restore failed; no database was changed');return 1
    finally:os.umask(oldmask)
    return 0
if __name__=='__main__':raise SystemExit(main())
