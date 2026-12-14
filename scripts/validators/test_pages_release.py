"""Offline release gates, including stale heads and incomplete Pages archives."""
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from build import pages_release as rel


class TestPagesRelease(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        work = Path(tmp.name)
        self.root, self.manifest, self.tar = work/'site', work/'manifest.json', work/'artifact.tar'
        for name in rel.REQUIRED:
            f = self.root/name
            f.parent.mkdir(exist_ok=True,parents=True)
            f.write_text('fixture')
        self.a, self.b = 'a'*40, 'b'*40
        self.manifest.write_text(json.dumps(dict(commit=self.a,hashes={})))
        rel.seal(self.root,self.manifest,self.tar,self.a)

    def test_head_changes_during_queue_or_retry(self):
        rel.guard(self.a,self.a,'workflow')
        for head, source in [(self.b,'workflow'),(self.a,'legacy'),(None,'workflow'),(self.a,'')]:
            with self.assertRaises(ValueError):
                rel.guard(head,self.a,source)
        rel.guard(self.b,self.b,'workflow')

    def test_pinned_verifier_and_broken_archive(self):
        with self.assertRaises(ValueError):
            rel.verify(self.tar,self.manifest,self.b)
        self.tar.write_bytes(self.tar.read_bytes()[:-1])
        with self.assertRaises(ValueError):
            rel.verify(self.tar,self.manifest,self.a)

    def test_incomplete_or_unsafe(self):
        for kind in ['missing','link','duplicate','traversal']:
            with self.subTest(kind=kind):
                with tarfile.open(self.tar,'w') as a:
                    for key in rel.REQUIRED:
                        if kind == 'missing' and key.endswith('research.json'):
                            continue
                        a.addfile(tarfile.TarInfo(key))
                    if kind!='missing':
                        x=tarfile.TarInfo({'link':'v2/link','duplicate':'index.html','traversal':'../index.html'}[kind])
                        if kind=='link':
                            x.type=tarfile.SYMTYPE
                        a.addfile(x)
                with self.assertRaises(ValueError):
                    rel.inventory(self.tar)

    def test_rollback_origin(self):
        repo='example/chart'
        run=dict(repository=dict(full_name=repo),head_repository=dict(full_name=repo),
                 head_branch='main',path='.github/workflows/pages.yml',conclusion='success',event='push')
        rel.trusted(run,repo)
        for bad in [dict(conclusion='failure'),dict(head_branch='test'),dict(event='pull_request'),
                    dict(path='dynamic/pages/pages-build-deployment'),dict(head_repository=dict(full_name='fork/chart'))]:
            with self.assertRaises(ValueError):
                rel.trusted({**run,**bad},repo)
