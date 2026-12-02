"""Publish the organizer's static files through the existing Timeweb vhost."""

import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time


VHOST = Path('/etc/nginx/sites-available/olympiad-desktop-relay')
RELEASES = Path('/srv/olympiad-organizer-ui')
DOMAIN = 'xn--80aaloaqinm.xn--b1amqadnhd.xn--p1ai'
BASELINE = '6453c08b5252bc09a4a32d519bcfc688d6118139abf0a69a704781f38fb39f03'
ANCHOR = b'    location = /demo-teacher {\n'
BEGIN = b'    # BEGIN olympiad organizer UI\n'
END = b'    # END olympiad organizer UI\n\n'
PLACEMENT = re.compile(re.escape(BEGIN) + rb'.*?' + re.escape(END), re.S)
ROUTES = {
    '/organizer': ('organizer.html', 'text/html'),
    '/organizer.html': ('organizer.html', 'text/html'),
    '/organizer-ui/organizer.js': ('organizer.js', 'application/javascript'),
    '/organizer-ui/admin-console.css': ('admin-console.css', 'text/css'),
    '/organizer-ui/styles.css': ('styles.css', 'text/css'),
}


def run(*args):
    command = subprocess.run(args, capture_output=True)
    if command.returncode:
        raise RuntimeError(f'{args[0]} failed: {command.stderr.decode(errors="replace")[:1200]}')
    return command.stdout


def get(path):
    raw = run('curl', '--silent', '--show-error', '--max-time', '12',
              '--resolve', f'{DOMAIN}:443:127.0.0.1', '--write-out', '\n%{http_code}',
              f'https://{DOMAIN}{path}')
    body, _, code = raw.rpartition(b'\n')
    return int(code), body


def verify_routes():
    code, body = get('/api/health')
    if code != 200 or json.loads(body).get('storage') != 'sqlite':
        raise RuntimeError('The official organizer needs the desktop SQLite server')
    for path in ('/api/organizer/session', '/api/organizer/story-runs'):
        code, body = get(path)
        if code != 401 or json.loads(body).get('ok') is not False:
            raise RuntimeError(f'Unexpected organizer authentication response at {path}')
    for path in ('/admin.html', '/api/admin/session'):
        if get(path)[0] != 404:
            raise RuntimeError(f'Expected the existing private-route block at {path}')
    for path in ('/demo-teacher/', '/api/constructor/v1/health'):
        if get(path)[0] != 200:
            raise RuntimeError(f'The existing route {path} is unavailable')


def prepare_files(source):
    shell = (source / 'organizer.html').read_bytes()
    for name in ('organizer.js', 'admin-console.css', 'styles.css'):
        reference = f'="/{name}?'.encode()
        if shell.count(reference) != 1:
            raise RuntimeError(f'Unexpected organizer reference for {name}')
        shell = shell.replace(reference, f'="/organizer-ui/{name}?'.encode())
    script = (source / 'admin.js').read_bytes()
    stylesheet = (source / 'admin-console.css').read_bytes()
    if b'function formatCountdown(' not in script or b'.admin-admission-clock' not in stylesheet:
        raise RuntimeError('Organizer timing controls are missing from the release')
    files = {'organizer.html': shell, 'organizer.js': script, 'admin-console.css': stylesheet,
             'styles.css': (source / 'styles.css').read_bytes()}
    return files


def stage_files(revision, files):
    if RELEASES.is_symlink():
        raise RuntimeError('Unexpected organizer release root')
    RELEASES.mkdir(mode=0o755, exist_ok=True)
    release = RELEASES / revision
    if release.is_symlink():
        raise RuntimeError('Unexpected organizer release directory')
    if not release.exists():
        with tempfile.TemporaryDirectory(dir=RELEASES, prefix='.staging-') as staged:
            candidate = Path(staged)
            for name, body in files.items():
                target = candidate / name
                target.write_bytes(body)
                target.chmod(0o644)
            candidate.chmod(0o755)
            candidate.rename(release)
    for name, body in files.items():
        published = release / name
        if not published.is_file() or published.is_symlink() or published.read_bytes() != body:
            raise RuntimeError(f'The existing organizer release differs at {name}')
    return release


def render_locations(release):
    locations = []
    for uri, (name, media_type) in ROUTES.items():
        locations.append(f'''    location = {uri} {{
        if ($request_method !~ ^(GET|HEAD)$) {{ return 405; }}
        alias {release / name};
        default_type {media_type};
        add_header Cache-Control "private, no-store" always;
        add_header X-Content-Type-Options nosniff always;
        add_header X-Frame-Options DENY always;
        add_header Referrer-Policy no-referrer always;
        add_header X-Olympiad-Organizer-UI "{release.name}" always;
    }}
''')
    locations.append('    location ^~ /organizer-ui/ { return 404; }\n')
    return BEGIN + '\n'.join(locations).encode() + END


def replace_vhost(data):
    with tempfile.NamedTemporaryFile(dir=VHOST.parent, prefix='.organizer-ui-', delete=False) as handle:
        temp = Path(handle.name)
        handle.write(data)
    try:
        shutil.copystat(VHOST, temp)
        os.replace(temp, VHOST)
    finally:
        temp.unlink(missing_ok=True)


def verify_assets(files):
    for uri, (name, _) in ROUTES.items():
        status, body = get(uri)
        if status != 200 or body != files[name]:
            raise RuntimeError(f'Organizer asset readback differs at {uri}')


def publish(source, revision):
    if not re.fullmatch(r'[a-f0-9]{40}', revision) or not VHOST.is_file() or VHOST.is_symlink():
        raise RuntimeError('Unexpected organizer revision or vhost')
    original = VHOST.read_bytes()
    baseline = PLACEMENT.sub(b'', original, count=1)
    if hashlib.sha256(baseline).hexdigest() != BASELINE or baseline.count(ANCHOR) != 1:
        raise RuntimeError('The active olympiad vhost differs from the inspected configuration')

    verify_routes()
    files = prepare_files(source)
    release = stage_files(revision, files)
    candidate = baseline.replace(ANCHOR, render_locations(release) + ANCHOR, 1)
    if candidate == original:
        verify_assets(files)
        print(json.dumps({'organizerUi': 'already installed', 'revision': revision}))
        return

    timestamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    backup = Path('/var/backups') / f'olympiad-before-organizer-ui-{timestamp}.conf'
    if backup.exists() or VHOST.read_bytes() != original:
        raise RuntimeError('The vhost or backup path changed during preflight')
    shutil.copy2(VHOST, backup)
    replace_vhost(candidate)
    try:
        run('nginx', '-t')
        run('systemctl', 'reload', 'nginx')
        for attempt in range(8):
            try:
                verify_assets(files)
                break
            except RuntimeError:
                if attempt == 7:
                    raise
                time.sleep(1)
        verify_routes()
    except Exception:
        if VHOST.read_bytes() != candidate:
            raise RuntimeError(f'Vhost changed during activation. Backup: {backup}')
        replace_vhost(original)
        run('nginx', '-t')
        run('systemctl', 'reload', 'nginx')
        raise
    print(json.dumps({'organizerUi': 'installed', 'revision': revision, 'backup': str(backup),
                      'vhostSha256': hashlib.sha256(candidate).hexdigest(),
                      'desktopStorage': 'sqlite', 'organizerAnonymous': 401,
                      'teacherDemo': 200, 'constructor': 200}))


if __name__ == '__main__':
    publish(Path(sys.argv[1]), sys.argv[2])
