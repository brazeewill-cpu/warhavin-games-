#!/usr/bin/env python3
"""Install the official, checksum-pinned Linux SDK CLI in a user-owned directory."""
import argparse
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
import zipfile

CLI_URL = 'https://dl.google.com/android/repository/commandlinetools-linux-15859902_latest.zip'
CLI_SHA256 = '4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583'


def extract_cli(archive, destination):
    """Reject traversal/symlinks before extracting an already verified archive."""
    with zipfile.ZipFile(archive) as zipped:
        for entry in zipped.infolist():
            parts = PurePosixPath(entry.filename).parts
            if not parts or parts[0] != 'cmdline-tools' or '..' in parts or '\\' in entry.filename:
                raise ValueError('Unexpected SDK archive path')
            if stat.S_ISLNK(entry.external_attr >> 16):
                raise ValueError('SDK archive symlinks are not accepted')
        zipped.extractall(destination)
    for executable in (destination / 'cmdline-tools' / 'bin').iterdir():
        executable.chmod(0o755)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True, help='User-owned Android SDK directory')
    parser.add_argument('--accept-sdk-license', action='store_true', help='Accept the Android SDK license linked in docs/ANDROID.md')
    args = parser.parse_args()
    if sys.platform != 'linux':
        parser.error('This bootstrap supports Linux; use Android Studio SDK Manager on other platforms.')
    if not args.accept_sdk_license:
        parser.error('Review https://developer.android.com/studio#command-tools and explicitly pass --accept-sdk-license.')
    env = os.environ.copy()
    for name in ('java', 'javac'):
        command = str(Path(env['JAVA_HOME']) / 'bin' / name) if env.get('JAVA_HOME') else name
        result = subprocess.run([command, '-version'], capture_output=True, text=True, check=True)
        version = result.stdout + result.stderr
        major = re.search(r'(?:version\s+"?|javac\s+)(\d+)', version)
        if not major or int(major[1]) < 17:
            parser.error('Install a complete JDK 17 or newer and set JAVA_HOME.')
    sdk = args.directory.expanduser().resolve()
    sdk.mkdir(parents=True, exist_ok=True)
    cli = sdk / 'cmdline-tools' / '22.0'
    marker = cli / '.slimewar-download-sha256'
    if cli.exists():
        if not marker.is_file() or marker.read_text().strip() != CLI_SHA256:
            parser.error('Existing CLI directory is not owned by this bootstrap; preserve it and choose another SDK directory.')
    else:
        with tempfile.TemporaryDirectory(prefix='.sdk-download-', dir=sdk) as temporary:
            stage = Path(temporary)
            archive = stage / 'cli.zip'
            # urllib preserves inherited proxy configuration and validates TLS by default.
            urllib.request.urlretrieve(CLI_URL, archive)
            with archive.open('rb') as downloaded:
                digest = hashlib.file_digest(downloaded, 'sha256').hexdigest()
            if digest != CLI_SHA256:
                raise ValueError('Official CLI archive SHA-256 mismatch; nothing was installed.')
            extract_cli(archive, stage)
            cli.parent.mkdir(parents=True, exist_ok=True)
            (stage / 'cmdline-tools').rename(cli)
            marker.write_text(CLI_SHA256 + '\n')
    env['ANDROID_HOME'] = str(sdk)
    env.setdefault('ANDROID_USER_HOME', str(sdk / '.android-user'))
    command = [str(cli / 'bin' / 'sdkmanager'), '--sdk_root=' + str(sdk)]
    proxy = urllib.parse.urlparse(env.get('HTTPS_PROXY', env.get('https_proxy', '')))
    if proxy.hostname:
        if proxy.username or proxy.password:
            parser.error('Configure authenticated Java proxies outside command-line arguments.')
        command += ['--proxy=http', '--proxy_host=' + proxy.hostname, '--proxy_port=' + str(proxy.port or 80)]
    # Accept only prompts for the requested platform/build tools, not every
    # unrelated license advertised by the SDK repository.
    subprocess.run(command + ['platforms;android-36', 'build-tools;35.0.0'],
                   input='y\n' * 30, text=True, env=env, check=True)
    print('SDK installed. Set ANDROID_HOME to:', sdk)
    print('No APK was built or device test executed by this setup command.')


if __name__ == '__main__':
    main()
