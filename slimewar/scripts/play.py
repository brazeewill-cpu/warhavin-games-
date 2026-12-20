#!/usr/bin/env python3
"""Verify and launch the extracted Slimewar browser game on localhost."""

import argparse
from contextlib import ExitStack
import errno
from functools import partial
from hashlib import sha256
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from mimetypes import guess_type
import os
from pathlib import Path
import re
import socket
import sys
from threading import Thread
from urllib.parse import unquote
import webbrowser


MANIFEST = 'integrity.json'
STARTUP_FILES = {
    'index.html', 'manifest.webmanifest', 'src/local-launch-help.js', 'src/main.js', 'styles.css', 'sw.js',
}
MIME_TYPES = {'.js': 'text/javascript', '.webmanifest': 'application/manifest+json'}
LOOPBACK_HOSTS = {'localhost', '127.0.0.1', '[::1]'}
DOCUMENT_POLICY = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; font-src 'self'; worker-src 'self'; manifest-src 'self'; "
    "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
)


def read_regular_file(root, name, size=None):
    path = root.joinpath(*name.split('/'))
    if path.resolve() != path or not path.is_file():
        raise ValueError(f'Expected a regular game file at {name}.')
    if size is not None and path.stat().st_size != size:
        raise ValueError(f'The size check failed for {name}.')
    return path.read_bytes()


def load_game(root):
    manifest_bytes = read_regular_file(root, MANIFEST)
    manifest = json.loads(manifest_bytes)
    if not isinstance(manifest, dict) or not isinstance(manifest.get('files'), list):
        raise ValueError('The game integrity manifest has an invalid file list.')

    assets = {}
    total = 0
    for entry in manifest['files']:
        if not isinstance(entry, dict):
            raise ValueError('The game integrity manifest has an invalid file record.')
        name, size, digest = entry.get('path'), entry.get('bytes'), entry.get('sha256')
        if (not isinstance(name, str) or any(c in name for c in '\\\x00:')
                or any(part in ('', '.', '..') for part in name.split('/'))
                or name == MANIFEST or name in assets):
            raise ValueError(f'Invalid or duplicate game file path {name!r}.')
        if (type(size) is not int or size < 0 or not isinstance(digest, str)
                or re.fullmatch('[0-9a-f]{64}', digest) is None):
            raise ValueError(f'Invalid integrity metadata for {name}.')
        data = read_regular_file(root, name, size)
        if len(data) != size or sha256(data).hexdigest() != digest:
            raise ValueError(f'The integrity check failed for {name}.')
        assets[name] = data
        total += size

    missing = STARTUP_FILES - assets.keys()
    if missing:
        raise ValueError(f'The game integrity manifest omits {", ".join(sorted(missing))}.')
    if type(manifest.get('totalBytes')) is not int or manifest['totalBytes'] != total:
        raise ValueError('The game integrity manifest has an invalid total size.')

    # Serve the validated snapshot. Requests never resolve a filesystem path.
    assets[MANIFEST] = manifest_bytes
    return assets, total


class GameHandler(BaseHTTPRequestHandler):
    # Do not leave a worker waiting forever on an idle local connection.
    timeout = 15

    def __init__(self, *args, assets, **kwargs):
        self.assets = assets
        super().__init__(*args, **kwargs)

    def do_GET(self):
        self.respond(include_body=True)

    def do_HEAD(self):
        self.respond(include_body=False)

    def respond(self, include_body):
        hosts = self.headers.get_all('Host', [])
        if len(hosts) != 1 or hosts[0].lower() not in self.server.allowed_hosts:
            self.send_error(HTTPStatus.MISDIRECTED_REQUEST)
            return
        path = unquote(self.path.partition('?')[0])
        name = 'index.html' if path == '/' else path[1:]
        data = self.assets.get(name) if path.startswith('/') else None
        if data is None:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        suffix = Path(name).suffix
        content_type = MIME_TYPES.get(suffix) or guess_type(name)[0] or 'application/octet-stream'
        self.send_response(HTTPStatus.OK)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        if suffix == '.html':
            self.send_header('Content-Security-Policy', DOCUMENT_POLICY)
            self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        if include_body:
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def log_message(self, format, *args):
        pass


class LocalGameServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can share an already occupied address.
    allow_reuse_address = os.name != 'nt'

    def server_bind(self):
        super().server_bind()
        self.allowed_hosts = {f'{host}:{self.server_port}' for host in LOOPBACK_HOSTS}
        if self.server_port == 80:
            self.allowed_hosts.update(LOOPBACK_HOSTS)


class IPv6LocalGameServer(LocalGameServer):
    address_family = socket.AF_INET6


def bind_ipv6(port, handler):
    if not socket.has_ipv6:
        return None
    try:
        return IPv6LocalGameServer(('::1', port), handler)
    except OSError as error:
        if (error.errno in (errno.EAFNOSUPPORT, errno.EPROTONOSUPPORT, errno.EADDRNOTAVAIL)
                or getattr(error, 'winerror', None) in (10047, 10043, 10049)):
            return None
        raise


def open_browser(url):
    try:
        if webbrowser.open(url):
            return
    except (OSError, webbrowser.Error):
        pass
    print(f'Open {url} in your browser to play.', file=sys.stderr, flush=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=Path(__file__).resolve().parent,
                        help='Game directory containing integrity.json. Defaults to the launcher directory.')
    parser.add_argument('--check', action='store_true', help='Verify the game files and exit.')
    parser.add_argument('--no-browser', action='store_true', help='Print the URL without opening a browser.')
    parser.add_argument('--port', type=int, default=3000,
                        help='Loopback port. Defaults to 3000 for the usual save origin. '
                             'A different port has separate saves. Use 0 for a temporary port.')
    args = parser.parse_args(argv)
    if not 0 <= args.port <= 65535:
        parser.error('--port must be between 0 and 65535.')

    try:
        assets, total = load_game(args.directory.expanduser().resolve())
    except (OSError, ValueError, RuntimeError) as error:
        print(f'Slimewar could not verify the game files. {error} '
              'Extract the entire browser ZIP or rebuild the source checkout.', file=sys.stderr)
        return 1
    if args.check:
        print(f'Verified {len(assets) - 1} game files ({total} bytes).')
        return 0

    handler = partial(GameHandler, assets=assets)
    port = args.port
    with ExitStack() as listeners:
        try:
            server = listeners.enter_context(LocalGameServer(('127.0.0.1', port), handler))
            port = server.server_port
            ipv6 = bind_ipv6(port, handler)
        except OSError as error:
            if error.errno == errno.EADDRINUSE or getattr(error, 'winerror', None) == 10048:
                print(f'Port {port} is already in use. Open http://localhost:{port}/ '
                      'if Slimewar is already running there. Otherwise stop the other server '
                      'and try again to keep the same save origin.', file=sys.stderr)
            else:
                print(f'Slimewar could not listen on localhost port {port}. {error}', file=sys.stderr)
            return 1

        # Browsers may prefer either localhost address. Publish the URL only after both binds.
        if ipv6 is not None:
            listeners.enter_context(ipv6)
            worker = Thread(target=ipv6.serve_forever, daemon=True)
            worker.start()
            listeners.callback(worker.join)
            listeners.callback(ipv6.shutdown)
        try:
            url = f'http://localhost:{port}/'
            print(url, flush=True)
            print('Press Ctrl+C to stop the game server.', flush=True)
            if not args.no_browser:
                Thread(target=open_browser, args=(url,), daemon=True).start()
            server.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
