"""Store a reviewed public original outside the project and Pages tree.

Usage: python3 scripts/build/evidence_vault.py FOLDER FILE EXPECTED_SHA256
Only supply public files cleared for retention. Metadata stays with its dataset.
Back up the external folder separately. Re-run to verify existing objects.
"""
import hashlib
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
import os

def store(root,source,expected):
    root=root.resolve()
    if root.is_relative_to(Path(__file__).resolve().parents[2]) or root.is_relative_to(Path.cwd().resolve()):
        raise ValueError('Use an external directory outside the checkout')
    if len(expected)!=64 or any(c not in 'abcdef0123456789' for c in expected):
        raise ValueError('SHA-256 required')
    dest=root/expected[:2]/expected
    dest.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    if dest.parent.resolve()!=dest.parent or dest.is_symlink():
        raise ValueError('Unexpected link')
    def verify(p):
        with p.open('rb') as f:
            h=hashlib.sha256()
            for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
        if h.hexdigest()!=expected:raise ValueError('Object hash mismatch')
    if not dest.exists():
        with NamedTemporaryFile(dir=dest.parent) as tmp,source.open('rb') as f:
            for block in iter(lambda:f.read(1024*1024),b''):tmp.write(block)
            tmp.flush()
            verify(Path(tmp.name))
            os.link(tmp.name,dest)
    verify(dest)
    return expected

if __name__=='__main__':
    print(store(Path(sys.argv[1]),Path(sys.argv[2]),sys.argv[3]))
