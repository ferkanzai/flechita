"""Build a relocatable Easel client. Usage: python3 scripts/desktop-release.py macos|windows"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile

root = Path(__file__).resolve().parents[1]
work = root / 'build' / 'portable'
release = root / 'build' / 'release'
bun_version = '1.4.4'


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def download(name, url, digest):
    dest = work / name
    if not dest.exists():
        print(f'Downloading {name}', flush=True)
        urllib.request.urlretrieve(url, dest)
    if sha256(dest) != digest:
        dest.unlink()
        raise ValueError(f'Checksum failed for {name}')
    return dest


def run(*args, cwd=root):
    subprocess.run(args, cwd=cwd, check=True)


def prepare(runtime, mac):
    # A fresh production-only install. Never ship a developer's working node_modules,
    # settings, local design documents, browser profile or cache.
    for name in ['package.json', 'bun.lock', 'GUIDE.md', 'LICENSE']:
        shutil.copyfile(root / name, runtime / name)
    run('bun', 'install', '--production', '--ignore-scripts', '--frozen-lockfile', '--linker', 'hoisted', cwd=runtime)
    modules = runtime / 'node_modules'
    shutil.rmtree(modules / '.bin', ignore_errors=True)
    for path in (modules / 'lucide-static').iterdir():
        if path.name not in ['icons', 'tags.json', 'package.json', 'LICENSE']:
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink()
    for folder in ['src', 'examples/sample.easel']:
        shutil.copytree(root / folder, runtime / folder, ignore=shutil.ignore_patterns('.DS_Store', '.env*', '*.log'))

    platform = 'darwin-aarch64' if mac else 'windows-x64'
    name = f'bun-{platform}-{bun_version}.tgz'
    bun = download('oven-' + name, f'https://registry.npmjs.org/@oven/bun-{platform}/-/{name}',
                   'be5f17d636d699b2eaa2c1a8ac802c87f0815ccb5fe26cbe63d2395354ae5d0d' if mac else
                   '2fa598bc6c8d20440929f9c18b6363c15323274dc0fc5031e33ea209e687121c')
    license_file = download('Bun-LICENSE.md', f'https://raw.githubusercontent.com/oven-sh/bun/bun-v{bun_version}/LICENSE.md',
                            '362fe32c954ec829240bd7429c53d705eef08c6bfa45ffc2d02005f857cba4dd')
    (runtime / 'licenses').mkdir()
    shutil.copyfile(license_file, runtime / 'licenses/Bun-LICENSE.md')
    binary = runtime / ('bun' if mac else 'bun.exe')
    with tarfile.open(bun) as archive:
        with binary.open('wb') as out:
            shutil.copyfileobj(archive.extractfile('package/bin/' + binary.name), out)
    binary.chmod(0o755)

    browsers = json.loads((modules / 'playwright-core/browsers.json').read_text())['browsers']
    version = next(b['browserVersion'] for b in browsers if b['name'] == 'chromium-headless-shell')
    target = 'mac-arm64' if mac else 'win64'
    browser = download(f'browser-{target}-{version}.zip',
                       f'https://storage.googleapis.com/chrome-for-testing-public/{version}/{target}/chrome-headless-shell-{target}.zip',
                       '94e4337b70cbc5638f0935fbc46b9f242bc7416f657e3fbe924baf348404b53d' if mac else
                       '5af4c82cf4b351ec4bad4c71dcf938af14fccea8a0eb0d5c2a7b49ccc922698c')
    with zipfile.ZipFile(browser) as archive:
        archive.extractall(runtime)
    if mac:
        (runtime / 'chrome-headless-shell-mac-arm64/chrome-headless-shell').chmod(0o755)


def windows(runtime):
    project = root / 'windows/Easel.csproj'
    run('dotnet', 'restore', project, '-r', 'win-x64')
    assets = json.loads((root / 'windows/obj/project.assets.json').read_text(encoding='utf-8-sig'))
    with zipfile.ZipFile(work / 'runtime.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=5) as out:
        for path in sorted(runtime.rglob('*')):
            if path.is_file() and not path.is_symlink():
                out.write(path, path.relative_to(runtime).as_posix())
        for cache in assets['packageFolders']:
            for folder in ['microsoft.web.webview2', 'microsoft.netcore.app.runtime.win-x64', 'microsoft.windowsdesktop.app.runtime.win-x64']:
                for path in sorted((Path(cache) / folder).glob('*/*')):
                    if path.name.upper().startswith(('LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES')):
                        out.write(path, 'licenses/' + path.relative_to(cache).as_posix())
    output = work / 'publish'
    run('dotnet', 'publish', project, '-c', 'Release', '-r', 'win-x64', '--self-contained',
        '-p:PortableEasel=true', '-o', output)
    dest = release / 'Easel-windows-x64.exe'
    shutil.copyfile(output / 'Easel.exe', dest)
    return dest


def macos(runtime):
    run('bun', 'scripts/build-app.ts', '--portable')
    app = root / 'build/macos-arm64/Easel.app'
    runtime.rename(app / 'Contents/Resources/runtime')
    run('codesign', '--force', '--sign', '-', app)
    run('codesign', '--verify', '--deep', '--strict', app)
    dest = release / 'Easel-macos-arm64.zip'
    run('ditto', '-c', '-k', '--keepParent', '--norsrc', app, dest)
    return dest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('platform', choices=['macos', 'windows'])
    mac = parser.parse_args().platform == 'macos'
    if mac and sys.platform != 'darwin':
        parser.error('The macOS build requires a Mac with the Xcode command line tools.')
    work.mkdir(parents=True, exist_ok=True)
    release.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as staging:
        runtime = Path(staging) / 'runtime'
        runtime.mkdir()
        prepare(runtime, mac)
        artifact = macos(runtime) if mac else windows(runtime)
    checksum = f'{sha256(artifact)}  {artifact.name}\n'
    (release / (artifact.name + '.sha256')).write_bytes(checksum.encode('ascii'))
    print(checksum, end='')
