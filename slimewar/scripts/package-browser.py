"""Create the downloadable game from the verified browser build."""

from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

from play import load_game, read_regular_file


ROOT = Path(__file__).resolve().parents[1]
OWNER = b'Slimewar browser package'


def package():
    release = ROOT / 'release'
    if read_regular_file(release, '.slimewar-build') != b'slimewar\n':
        raise ValueError('Expected a Slimewar build in release/.')
    files, _ = load_game(release / 'site')
    extras = {'play.py': 'scripts/play.py', 'START-HERE.txt': 'docs/BROWSER-START.txt'}
    names = {name.casefold() for name in files}
    if len(names) != len(files) or names.intersection(name.casefold() for name in extras):
        raise ValueError('Conflicting filenames in the browser package.')
    for name, source in extras.items():
        files[name] = read_regular_file(ROOT, source)

    output = release / 'slimewar-playable.zip'
    if output.is_symlink() or (output.exists() and not output.is_file()):
        raise ValueError('Expected a regular ZIP output file.')
    if output.exists():
        with ZipFile(output) as previous:
            if previous.comment != OWNER:
                raise ValueError('Refusing to replace an unrelated ZIP.')

    # Keep a working download intact until the entire replacement is ready.
    with TemporaryDirectory(dir=release) as temporary:
        staged = Path(temporary) / output.name
        with ZipFile(staged, 'x') as archive:
            archive.comment = OWNER
            for name in sorted(files):
                # ZipInfo defaults to a fixed timestamp. Ignore host file metadata.
                entry = ZipInfo(name)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, files[name], compress_type=ZIP_DEFLATED, compresslevel=9)
        staged.replace(output)
    print(f'Packaged {len(files)} files, {output.stat().st_size} bytes in {output.relative_to(ROOT)}.')


if __name__ == '__main__':
    try:
        package()
    except (OSError, ValueError, BadZipFile) as error:
        raise SystemExit(f'Browser packaging failed: {error}') from error
