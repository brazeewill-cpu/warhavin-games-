#!/usr/bin/env python3
"""Verify the browser package launcher with an extracted game directory."""

from contextlib import closing
import errno
from hashlib import sha256
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest
from urllib.parse import urlsplit
from zipfile import ZipFile


LAUNCHER = Path(__file__).resolve().parents[1] / 'scripts' / 'play.py'
FILES = {
    'index.html': b'<!doctype html><title>Slimewar test</title>',
    'water-lab.html': b'<!doctype html><title>Water lab test</title>',
    'src/local-launch-help.js': b'/* startup loader test */\n',
    'src/main.js': b'export const loaded = true;\n',
    'styles.css': b'body { margin: 0; }\n',
    'sw.js': b'/* service worker test */\n',
    'manifest.webmanifest': b'{"name":"Slimewar test"}\n',
}


def ipv6_loopback_available():
    if not socket.has_ipv6:
        return False
    try:
        with socket.socket(socket.AF_INET6, socket.SOCK_STREAM) as probe:
            probe.bind(('::1', 0))
    except OSError as error:
        if (error.errno in (errno.EAFNOSUPPORT, errno.EPROTONOSUPPORT, errno.EADDRNOTAVAIL)
                or getattr(error, 'winerror', None) in (10047, 10043, 10049)):
            return False
        raise
    return True


class BrowserLauncherTests(unittest.TestCase):
    def setUp(self):
        workspace = TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.workspace = Path(workspace.name)
        self.site = self.workspace / 'Slimewar Game'
        (self.site / 'src').mkdir(parents=True)
        for name, data in FILES.items():
            (self.site / name).write_bytes(data)
        self.launcher = self.site / 'play.py'
        shutil.copyfile(LAUNCHER, self.launcher)
        self.records = [
            {'path': name, 'bytes': len(data), 'sha256': sha256(data).hexdigest()}
            for name, data in FILES.items()
        ]
        self.write_manifest(self.records)

    def write_manifest(self, records):
        document = {'files': records, 'totalBytes': sum(entry['bytes'] for entry in records)}
        (self.site / 'integrity.json').write_text(json.dumps(document), encoding='utf-8')

    def run_launcher(self, *args):
        return subprocess.run([sys.executable, str(self.launcher), *args], cwd=self.workspace,
                              capture_output=True, text=True, timeout=8)

    def prepare_package(self):
        root = self.workspace / 'Slimewar source'
        for folder in ('scripts', 'docs', 'release'):
            (root / folder).mkdir(parents=True)
        self.packager = root / 'scripts/package-browser.py'
        shutil.copyfile(LAUNCHER.with_name(self.packager.name), self.packager)
        self.launcher.rename(root / 'scripts/play.py')
        (root / 'docs/BROWSER-START.txt').write_bytes(b'Launch instructions')
        (root / 'release/.slimewar-build').write_bytes(b'slimewar\n')
        self.site = self.site.rename(root / 'release/site')
        return root / 'release/slimewar-playable.zip'

    def run_packager(self):
        return subprocess.run([sys.executable, '-B', str(self.packager)], cwd=self.workspace,
                              capture_output=True, text=True, timeout=8)

    def test_package_is_reproducible_and_runs_after_extraction(self):
        archive = self.prepare_package()
        (self.site / 'unused.txt').write_bytes(b'unlisted')
        first = self.run_packager()
        self.assertEqual(first.returncode, 0, first.stderr)
        previous = archive.read_bytes()
        os.utime(self.site / 'index.html', (1000000000, 1000000000))
        second = self.run_packager()
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(archive.read_bytes(), previous)
        extracted = self.workspace / 'Downloaded game'
        with ZipFile(archive) as package:
            self.assertCountEqual(package.namelist(), [*FILES, 'integrity.json', 'play.py', 'START-HERE.txt'])
            self.assertEqual(package.read('START-HERE.txt'), b'Launch instructions')
            self.assertEqual(package.read('play.py'), LAUNCHER.read_bytes())
            package.extractall(extracted)
        self.launcher = extracted / 'play.py'
        checked = self.run_launcher('--check')
        self.assertEqual(checked.returncode, 0, checked.stderr)

    def test_package_preserves_previous_zip_on_corruption_or_linked_input(self):
        archive = self.prepare_package()
        built = self.run_packager()
        self.assertEqual(built.returncode, 0, built.stderr)
        previous = archive.read_bytes()
        asset = self.site / 'src/main.js'
        original = asset.rename(self.workspace / 'original.js')
        asset.write_bytes(b'x' * len(FILES['src/main.js']))
        self.assertNotEqual(self.run_packager().returncode, 0)
        self.assertEqual(archive.read_bytes(), previous)
        asset.unlink()
        asset.symlink_to(original)
        self.assertNotEqual(self.run_packager().returncode, 0)
        self.assertEqual(archive.read_bytes(), previous)
        asset.unlink()
        original.rename(asset)
        # A case-insensitive extractor must never conflate a game file with the launcher.
        (self.site / 'PLAY.py').write_bytes(b'')
        self.write_manifest([*self.records, {'path': 'PLAY.py', 'bytes': 0, 'sha256': sha256(b'').hexdigest()}])
        self.assertNotEqual(self.run_packager().returncode, 0)
        self.assertEqual(archive.read_bytes(), previous)

    def test_package_refuses_unrelated_archives_and_output_links(self):
        archive = self.prepare_package()
        with ZipFile(archive, 'w') as unrelated:
            unrelated.writestr('keep.txt', b'keep')
        previous = archive.read_bytes()
        self.assertNotEqual(self.run_packager().returncode, 0)
        self.assertEqual(archive.read_bytes(), previous)
        archive.unlink()
        built = self.run_packager()
        self.assertEqual(built.returncode, 0, built.stderr)
        target = archive.rename(self.workspace / 'linked.zip')
        previous = target.read_bytes()
        archive.symlink_to(target)
        self.assertNotEqual(self.run_packager().returncode, 0)
        self.assertTrue(archive.is_symlink())
        self.assertEqual(target.read_bytes(), previous)

    def test_check_uses_launcher_directory_and_detects_damaged_assets(self):
        checked = self.run_launcher('--check')
        self.assertEqual(checked.returncode, 0, checked.stderr)
        self.assertIn(f'Verified {len(FILES)} game files', checked.stdout)
        changed = self.site / 'src/main.js'
        changed.write_bytes(b'x' * len(FILES['src/main.js']))
        failed = self.run_launcher('--check')
        self.assertEqual(failed.returncode, 1)
        self.assertIn('integrity check failed for src/main.js', failed.stderr)
        changed.unlink()
        failed = self.run_launcher('--check')
        self.assertEqual(failed.returncode, 1)
        self.assertIn('Expected a regular game file at src/main.js', failed.stderr)

    def test_check_rejects_invalid_and_duplicate_manifest_paths(self):
        for name in ('../outside.txt', '/absolute.txt', 'src\\main.js', 'index.html'):
            with self.subTest(name=name):
                self.write_manifest([*self.records, {**self.records[0], 'path': name}])
                failed = self.run_launcher('--check')
                self.assertEqual(failed.returncode, 1)
                self.assertIn('Invalid or duplicate game file path', failed.stderr)
        for name in ('index.html', 'src/local-launch-help.js'):
            with self.subTest(missing=name):
                self.write_manifest([entry for entry in self.records if entry['path'] != name])
                failed = self.run_launcher('--check')
                self.assertEqual(failed.returncode, 1)
                self.assertIn(f'manifest omits {name}', failed.stderr)

    def test_cli_serves_the_verified_game_and_blocks_unlisted_files(self):
        (self.site / 'unused.txt').write_text('test data', encoding='utf-8')
        output = self.workspace / 'launch.log'
        with output.open('wb') as log:
            process = subprocess.Popen(
                [sys.executable, str(LAUNCHER), '--directory', str(self.site), '--no-browser', '--port', '0'],
                cwd=self.workspace, stdout=log, stderr=subprocess.STDOUT,
            )
            try:
                deadline = time.monotonic() + 8
                while not output.stat().st_size and process.poll() is None and time.monotonic() < deadline:
                    time.sleep(.02)
                lines = output.read_text(encoding='utf-8').splitlines()
                self.assertTrue(lines, 'The launcher did not report a URL.')
                address = urlsplit(lines[0])
                self.assertEqual(address.hostname, 'localhost', lines)
                self.assertGreater(address.port, 0)

                def request(method, path, host='127.0.0.1', headers=None):
                    with closing(HTTPConnection(host, address.port, timeout=4)) as connection:
                        connection.request(method, path, headers=headers or {})
                        response = connection.getresponse()
                        return response.status, response.headers, response.read()

                status, headers, data = request('GET', '/')
                self.assertEqual(status, 200)
                self.assertEqual(data, FILES['index.html'])
                self.assertIn("script-src 'self'", headers['Content-Security-Policy'])
                self.assertIn("object-src 'none'", headers['Content-Security-Policy'])
                for page in ('/', '/index.html', '/water-lab.html'):
                    status, policy, _ = request('HEAD', page)
                    self.assertEqual(status, 200)
                    self.assertEqual(policy['X-Frame-Options'], 'DENY')
                    self.assertEqual(policy['Content-Security-Policy'], headers['Content-Security-Policy'])
                    self.assertEqual(policy['Cross-Origin-Resource-Policy'], 'same-origin')
                hosts = ['localhost']
                if ipv6_loopback_available():
                    hosts.append('::1')
                for host in hosts:
                    with self.subTest(host=host):
                        status, _, data = request('GET', '/', host)
                        self.assertEqual(status, 200)
                        self.assertEqual(data, FILES['index.html'])
                        self.assertEqual(request('GET', '/integrity.json', host)[2],
                                         (self.site / 'integrity.json').read_bytes())
                self.assertEqual(request('GET', '/', headers={'Host': f'LOCALHOST:{address.port}'})[0], 200)
                self.assertEqual(request('GET', '/', headers={'Host': f'example.invalid:{address.port}'})[0], 421)
                other_port = 1 if address.port != 1 else 2
                self.assertEqual(request('HEAD', '/', headers={'Host': f'localhost:{other_port}'})[0], 421)
                status, headers, data = request('GET', '/src/main.js?v=1')
                self.assertEqual(status, 200)
                self.assertEqual(headers.get_content_type(), 'text/javascript')
                self.assertEqual(headers['Cross-Origin-Resource-Policy'], 'same-origin')
                self.assertEqual(data, FILES['src/main.js'])
                status, headers, data = request('HEAD', '/manifest.webmanifest')
                self.assertEqual(status, 200)
                self.assertEqual(headers.get_content_type(), 'application/manifest+json')
                self.assertEqual(int(headers['Content-Length']), len(FILES['manifest.webmanifest']))
                self.assertEqual(data, b'')
                self.assertEqual(request('GET', '/sw.js')[2], FILES['sw.js'])
                self.assertEqual(request('GET', '/integrity.json')[2], (self.site / 'integrity.json').read_bytes())
                for path in ('/src/', '/play.py', '/unused.txt', '/%2e%2e/launch.log'):
                    with self.subTest(path=path):
                        self.assertEqual(request('GET', path)[0], 404)
            finally:
                process.terminate()
                try:
                    process.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=4)

    def test_an_occupied_port_preserves_the_requested_origin(self):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
            listener.bind(('127.0.0.1', 0))
            listener.listen()
            port = listener.getsockname()[1]
            failed = self.run_launcher('--no-browser', '--port', str(port))
        self.assertEqual(failed.returncode, 1)
        self.assertFalse(failed.stdout)
        self.assertIn(f'Port {port} is already in use', failed.stderr)
        self.assertIn(f'http://localhost:{port}/', failed.stderr)
        self.assertIn('same save origin', failed.stderr)

    def test_an_occupied_ipv6_port_rejects_the_same_origin(self):
        if not ipv6_loopback_available():
            self.skipTest('IPv6 loopback is unavailable')
        with socket.socket(socket.AF_INET6, socket.SOCK_STREAM) as listener:
            listener.bind(('::1', 0))
            listener.listen()
            port = listener.getsockname()[1]
            failed = self.run_launcher('--no-browser', '--port', str(port))
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as released:
                released.bind(('127.0.0.1', port))
        self.assertEqual(failed.returncode, 1)
        self.assertFalse(failed.stdout)
        self.assertIn(f'Port {port} is already in use', failed.stderr)
        self.assertIn(f'http://localhost:{port}/', failed.stderr)
        self.assertIn('same save origin', failed.stderr)


if __name__ == '__main__':
    unittest.main()
