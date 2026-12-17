"""Test the current platform's release artifact outside the checkout, without an installed Bun."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from platform import machine
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

release = Path(__file__).resolve().parents[1] / 'build/release'
mac = sys.platform == 'darwin'
if not mac and sys.platform != 'win32':
    sys.exit('Run on macOS or Windows.')


def check_mcp(command, env, cwd):
    with subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          encoding='utf-8') as agent:
        def send(**fields):
            agent.stdin.write(json.dumps(dict(jsonrpc='2.0', **fields)) + '\n')
            agent.stdin.flush()
            if 'id' not in fields:
                return
            response = json.loads(agent.stdout.readline())
            assert response['id'] == fields['id'] and 'result' in response, str(response)[:500]
            result = response['result']
            assert not result.get('isError'), str(result)[:500]
            return result

        try:
            hello = send(id=1, method='initialize', params={
                'protocolVersion': '2025-03-26', 'capabilities': {}, 'clientInfo': {'name': 'smoke', 'version': '1'}
            })
            assert hello['serverInfo']['name'] == 'flechita'
            send(method='notifications/initialized')
            flows = send(id=2, method='tools/call', params={'name': 'list_flows', 'arguments': {}})
            assert 'Share a sighting' in flows['content'][0]['text']
            shot = send(id=3, method='tools/call', params={'name': 'screenshot', 'arguments': {'screen': 'ntd402'}})
            assert shot['content'][0]['data'].startswith('iVBORw0KGgo')
            assert 'No layout problems' in shot['content'][1]['text'], shot['content'][1]['text']
            agent.stdin.close()
            assert agent.wait(timeout=15) == 0
        finally:
            if agent.poll() is None:
                agent.kill()


def check(folder, arch):
    artifact = release / (f'Flechita-macos-{arch}.zip' if mac else 'Flechita-windows-x64.exe')
    assert hashlib.sha256(artifact.read_bytes()).hexdigest() == Path(str(artifact) + '.sha256').read_text().split()[0]
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = str(sock.getsockname()[1])
    origin = 'http://127.0.0.1:' + port
    home = folder / 'profile'
    env = dict(os.environ, FLECHITA_HOME=str(home), FLECHITA_PORT=port, FLECHITA_WARM='0',
               PLAYWRIGHT_BROWSERS_PATH=str(folder / 'no-browser-cache'))
    if mac:
        env.update(HOME=str(folder), CFFIXED_USER_HOME=str(folder), PATH='/usr/bin:/bin:/usr/sbin:/sbin')
        subprocess.run(['ditto', '-x', '-k', artifact, folder], check=True)
        app = folder / 'Flechita.app'
        subprocess.run(['codesign', '--verify', '--deep', '--strict', app], check=True)
        exe = app / 'Contents/MacOS/Flechita'
    else:
        exe = folder / artifact.name
        shutil.copyfile(artifact, exe)

    def api(path, body=None):
        with urllib.request.urlopen(origin + '/api/' + path, data=body, timeout=15) as response:
            return json.load(response)

    pid = None
    try:
        # --smoke exits only when the embedded web view has loaded the viewer.
        if mac:
            # Simulate the outgoing server holding the port through the first bind.
            with socket.socket() as outgoing:
                outgoing.bind(('127.0.0.1', int(port)))
                with subprocess.Popen([exe, '--smoke'], cwd=folder, env=env) as launch:
                    try:
                        log = home / 'server.log'
                        deadline = time.monotonic() + 30
                        while not (log.exists() and 'could not listen' in log.read_text(errors='replace')):
                            assert launch.poll() is None and time.monotonic() < deadline, 'Expected a bind conflict'
                            time.sleep(0.025)
                        outgoing.close()
                        assert launch.wait(timeout=150) == 0, 'Failed to recover after the port was released'
                    finally:
                        if launch.poll() is None:
                            launch.kill()
        else:
            subprocess.run([exe, '--smoke'], cwd=folder, env=env, check=True, timeout=150)
        health = api('health')
        assert health['app'] == 'flechita'
        pid = health['pid']
        if mac:
            subprocess.run([exe, '--smoke'], cwd=folder, env=env, check=True, timeout=150)
            assert api('health')['pid'] == pid, 'Relaunch replaced the healthy server'
        assert api('projects') == []
        sample = api('sample', b'{}')
        assert sample['name'] == 'Field notes' and sample['screenCount'] == 6
        mcp = api('about')['command']
        command = [mcp['command'], *mcp['args']]
        assert Path(command[0]).resolve().is_relative_to(folder.resolve())
        check_mcp(command, env, sample['dir'])
        if mac:
            subprocess.run(['codesign', '--verify', '--deep', '--strict', app], check=True)
        print(f'{artifact.name} verified. Native viewer, local sample, MCP and bundled screenshot engine passed.')
    except Exception:
        if (home / 'server.log').exists():
            print((home / 'server.log').read_text(errors='replace')[-2000:], file=sys.stderr)
        raise
    finally:
        if pid:
            os.kill(pid, signal.SIGTERM)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--arch', choices=['arm64', 'x64'], default='arm64' if mac and machine() == 'arm64' else 'x64')
args = parser.parse_args()
if not mac and args.arch != 'x64':
    parser.error('The standalone Windows build targets x64.')
with tempfile.TemporaryDirectory(prefix="Flechita's standalone test ") as temp:
    check(Path(temp), args.arch)
