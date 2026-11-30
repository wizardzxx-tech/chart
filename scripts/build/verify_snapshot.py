"""Confirm that an existing Pages delivery serves the exact staged artifact."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import sys
from time import sleep
from urllib.error import URLError
from urllib.parse import urljoin
from urllib.request import urlopen


def matches(base, hashes):
    def check(item):
        path, expected = item
        try:
            address = urljoin(base, f'{path}?verify={expected[:12]}')
            with urlopen(address, timeout=7) as response:
                digest = sha256(response.read()).hexdigest()
            return digest == expected
        except (URLError, TimeoutError, OSError):
            return False

    # Check one of the most frequently changed files first. Avoid a full fan-out
    # while Pages is still serving the previous deployment.
    status = 'v2/update-center/status.json'
    if status not in hashes or not check((status, hashes[status])):
        return False
    with ThreadPoolExecutor(max_workers=8) as pool:
        return all(pool.map(check, ((p, h) for p, h in hashes.items() if p != status)))


if __name__ == '__main__':
    manifest, canonical, attempts = sys.argv[1:4]
    selected = json.loads(Path(manifest).read_text())['hashes']
    for i in range(int(attempts)):
        if i:
            sleep(8)
        if matches(canonical, selected):
            print('The production website is serving the validated snapshot.')
            sys.exit(0)
    print('The validated snapshot still requires a Pages deployment.')
    sys.exit(1)
