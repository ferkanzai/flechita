"""Build the standalone Windows x64 client with Bun, .NET 10 and Python 3."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import urllib.request
import zipfile

root = Path(__file__).resolve().parents[1]
work = root / 'build' / 'portable'
deps = work / 'deps'
deps.mkdir(parents=True, exist_ok=True)
for name in ['package.json', 'bun.lock']:
    shutil.copyfile(root / name, deps / name)
subprocess.run(['bun', 'install', '--production', '--ignore-scripts', '--frozen-lockfile'], cwd=deps, check=True)


def download(name, url, digest):
    dest = work / name
    if not dest.exists():
        urllib.request.urlretrieve(url, dest)
    if hashlib.sha256(dest.read_bytes()).hexdigest() != digest:
        dest.unlink()
        raise ValueError(f'Checksum failed for {name}')
    return dest


bun = download('oven-bun-windows-x64-1.4.4.tgz',
               'https://registry.npmjs.org/@oven/bun-windows-x64/-/bun-windows-x64-1.4.4.tgz',
               '2fa598bc6c8d20440929f9c18b6363c15323274dc0fc5031e33ea209e687121c')
license_file = download('Bun-LICENSE.md', 'https://raw.githubusercontent.com/oven-sh/bun/bun-v1.4.4/LICENSE.md',
                        '362fe32c954ec829240bd7429c53d705eef08c6bfa45ffc2d02005f857cba4dd')
browsers = json.loads((deps / 'node_modules/playwright-core/browsers.json').read_text())['browsers']
version = next(b['browserVersion'] for b in browsers if b['name'] == 'chromium-headless-shell')
browser = download('browser.zip',
                   f'https://storage.googleapis.com/chrome-for-testing-public/{version}/win64/chrome-headless-shell-win64.zip',
                   '5af4c82cf4b351ec4bad4c71dcf938af14fccea8a0eb0d5c2a7b49ccc922698c')

project = root / 'windows/Easel.csproj'
subprocess.run(['dotnet', 'restore', project, '-r', 'win-x64'], check=True)
assets = json.loads((root / 'windows/obj/project.assets.json').read_text(encoding='utf-8-sig'))
payload = work / 'runtime.zip'
with zipfile.ZipFile(payload, 'w', zipfile.ZIP_DEFLATED, compresslevel=5) as out:
    for folder in [root / 'src', deps / 'node_modules']:
        for path in sorted(folder.rglob('*')):
            if not path.is_file() or path.is_symlink() or path.name == '.DS_Store':
                continue
            rel = path.relative_to(folder.parent).as_posix()
            if rel.startswith('node_modules/lucide-static/') and not rel.startswith('node_modules/lucide-static/icons/') and path.name not in ['tags.json', 'package.json', 'LICENSE']:
                continue
            out.write(path, rel)
    for name in ['GUIDE.md', 'LICENSE', 'package.json']:
        out.write(root / name, name)
    out.write(license_file, 'licenses/Bun-LICENSE.md')
    for cache in assets['packageFolders']:
        for folder in ['microsoft.web.webview2', 'microsoft.netcore.app.runtime.win-x64', 'microsoft.windowsdesktop.app.runtime.win-x64']:
            for path in sorted((Path(cache) / folder).glob('*/*')):
                if path.name.upper().startswith(('LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES')):
                    out.write(path, 'licenses/' + path.relative_to(cache).as_posix())
    with tarfile.open(bun) as archive:
        out.writestr('bun.exe', archive.extractfile('package/bin/bun.exe').read())
    with zipfile.ZipFile(browser) as archive:
        for name in archive.namelist():
            if not name.endswith('/'):
                out.writestr(name, archive.read(name))

output = work / 'publish'
subprocess.run(['dotnet', 'publish', project, '-c', 'Release', '-r', 'win-x64', '--self-contained',
                '-p:PortableEasel=true', '-o', output], check=True)
shutil.copyfile(output / 'Easel.exe', root / 'windows/Easel.exe')
