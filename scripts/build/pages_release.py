"""Pages release checks. Never extract untrusted tar members or run code from an artifact."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tarfile

REQUIRED = {'index.html', 'v2/index.html', 'v2/update-center/status.json',
            'v2/innovative-drugs/immunology/research.json', 'v2/drugs/review-index.json',
            'v2/catalog/data.json', 'v2/dashboard/dashboard.json'}
ALLOWED = {'.github/workflows/'+k+'.yml' for k in
           ['pages', 'daily_update', 'weekly_update', 'monthly_update', 'manual_update']}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def valid_sha(s):
    require(re.fullmatch('[0-9a-f]{40}', s or ''), 'Expected a full Git commit')
    return s


def digest(b):
    return hashlib.sha256(b).hexdigest()


def read(p):
    return json.loads(Path(p).read_bytes())


def inventory(archive):
    files = {}
    with tarfile.open(archive, 'r:') as package:
        for member in package:
            key = PurePosixPath(member.name)
            require(not key.is_absolute() and '..' not in key.parts, 'Unsafe path')
            if member.isdir():
                continue
            name = str(key)
            require(member.isfile() and name not in files, 'Link or duplicate: '+name)
            require(name in {'index.html', '.nojekyll', 'release.json'} or name.startswith('v2/'),
                    'Unexpected root: '+name)
            files[name] = digest(package.extractfile(member).read())
    require(REQUIRED <= files.keys(), 'Incomplete Pages artifact')
    return files


def verify(archive, manifest, expected):
    m = read(manifest)
    require(valid_sha(m['commit']) == valid_sha(expected), 'Manifest revision mismatch')
    require(digest(Path(archive).read_bytes()) == m['tar_sha256'], 'Archive digest mismatch')
    files = inventory(archive)
    require(files == m['artifact_hashes'], 'Archive member mismatch')
    files.pop('.nojekyll', None)
    require(files == m['hashes'], 'Public file set mismatch')
    if 'release.json' in files:
        with tarfile.open(archive) as tar:
            marker = next(x for x in tar if str(PurePosixPath(x.name)) == 'release.json')
            require(json.load(tar.extractfile(marker))['commit'] == expected, 'Marker revision mismatch')
    else:
        require(expected == '6cf2f6216b02bde2ea5e565b0dfa991e7b190ba3', 'Missing release marker')


def seal(directory, manifest, archive, expected):
    site = Path(directory)
    m = read(manifest)
    require(m['commit'] == valid_sha(expected), 'Build revision changed')
    (site/'release.json').write_text(json.dumps({'commit':expected})+'\n')
    files = {}
    for p in sorted(site.rglob('*')):
        require(not p.is_symlink(), 'Unexpected symlink')
        if p.is_dir():
            continue
        name = p.relative_to(site).as_posix()
        require(p.is_file() and p.stat().st_nlink == 1, name)
        files[name] = digest(p.read_bytes())
    # Use the same native tar layout as upload-pages-artifact: root and
    # directory entries precede their contents, with relative ./ paths.
    subprocess.run(['tar','-cf',str(Path(archive).resolve()),'-C',str(site),'.'],
                   env={**os.environ, 'COPYFILE_DISABLE':'1'}, check=True)
    require(m['hashes'].items() <= files.items(), 'Staging changed after manifest creation')
    save(manifest, archive, m, files)
    verify(archive, manifest, expected)


def save(manifest, archive, m, files):
    m['artifact_hashes'] = files
    m['hashes'] = {k:v for k,v in files.items() if k != '.nojekyll'}
    m['tar_sha256'] = digest(Path(archive).read_bytes())
    Path(manifest).write_text(json.dumps(m, indent=2)+'\n')


def guard(actual, snapshot, source):
    require(valid_sha(actual) == valid_sha(snapshot), 'Superseded by a different main commit')
    require(source == 'workflow', 'Settings > Pages > Source must be GitHub Actions')


def gh(*args):
    return subprocess.check_output(['gh', *args], text=True).strip()


def current():
    repo = os.environ['GITHUB_REPOSITORY']
    source = gh('api', 'repos/'+repo+'/pages', '--jq', '.build_type')
    head = gh('api', 'repos/'+repo+'/git/ref/heads/main', '--jq', '.object.sha')
    print('Pages source:', source, 'main:', head, 'snapshot:', os.environ['SNAPSHOT'])
    guard(head, os.environ['SNAPSHOT'], source)


def trusted(run, repo):
    require(run['repository']['full_name'] == repo == run['head_repository']['full_name']
            and run['head_branch'] == 'main' and run['path'] in ALLOWED
            and run['conclusion'] == 'success' and run['event'] in ('push','schedule','workflow_dispatch'),
            'Rollback requires a successful main release from this repository')


def restore(run_id, directory):
    require(re.fullmatch('[1-9][0-9]*', run_id), 'Expected a workflow run ID')
    repo = os.environ['GITHUB_REPOSITORY']
    trusted(json.loads(gh('api', f'repos/{repo}/actions/runs/{run_id}')), repo)
    archive = Path(directory)/'artifact.tar'
    manifest = Path(directory)/'chart-manifest.json'
    for name in ('github-pages','pages-verification-manifest','online-verification'):
        gh('run','download',run_id,'--repo',repo,'--name',name,'--dir',directory)
    m = read(manifest)
    revision = valid_sha(m['commit'])
    report = read(Path(directory)/'online-verification.json')
    require(report['commit'] == revision and report['counts']['failed'] == 0
            and report['counts']['passed'] > 0, 'Missing successful browser evidence')
    subprocess.run(['git','merge-base','--is-ancestor',revision,'HEAD'],check=True)
    if run_id == '49239290542' and revision == '6cf2f6216b02bde2ea5e565b0dfa991e7b190ba3':
        require(digest(archive.read_bytes()) == '4f71d7227798a98b59d4b8a0d3d6a88040223755b0f36462a2cb6e722a95f151', 'Pre-migration backup mismatch')
        save(manifest, archive, m, inventory(archive))
    verify(archive, manifest, revision)
    print('Restoring verified deployment', run_id, revision)


if __name__ == '__main__':
    {'seal': seal, 'verify': verify, 'current': current, 'restore': restore}[sys.argv[1]](*sys.argv[2:])
