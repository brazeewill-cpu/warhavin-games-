"""Regression checks for Android tooling, integrity and advisory review."""
import importlib.util
import hashlib
import json
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('android_setup', Path(__file__).parents[1] / 'scripts/setup-android.py')
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class AndroidArchiveTests(unittest.TestCase):
    def test_valid_cli_preserves_content_and_executable_launcher(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with zipfile.ZipFile(root / 'cli.zip', 'w') as archive:
                archive.writestr('cmdline-tools/bin/sdkmanager', '#!/bin/sh\nexit 0\n')
            setup.extract_cli(root / 'cli.zip', root / 'stage')
            launcher = root / 'stage/cmdline-tools/bin/sdkmanager'
            self.assertEqual(launcher.read_text(), '#!/bin/sh\nexit 0\n')
            self.assertTrue(launcher.stat().st_mode & stat.S_IXUSR)

    def test_traversal_is_rejected_before_any_archive_entry_is_written(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with zipfile.ZipFile(root / 'cli.zip', 'w') as archive:
                archive.writestr('cmdline-tools/bin/sdkmanager', 'safe first entry')
                archive.writestr('cmdline-tools/../../outside', 'unsafe')
            with self.assertRaises(ValueError):
                setup.extract_cli(root / 'cli.zip', root / 'stage')
            self.assertFalse((root / 'stage').exists())
            self.assertFalse((root / 'outside').exists())

    def test_symlink_and_absolute_paths_are_rejected(self):
        for entry in ('/cmdline-tools/bin/escape', 'cmdline-tools/bin/link'):
            with self.subTest(entry=entry), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                info = zipfile.ZipInfo(entry)
                info.create_system = 3
                info.external_attr = (stat.S_IFLNK | 0o777) << 16
                with zipfile.ZipFile(root / 'cli.zip', 'w') as archive:
                    archive.writestr(info, '/etc/passwd')
                with self.assertRaises(ValueError):
                    setup.extract_cli(root / 'cli.zip', root / 'stage')
                self.assertFalse((root / 'stage').exists())


class GradleWrapperTests(unittest.TestCase):
    def verify_fixture(self, jar=b'reviewed wrapper fixture', pin=None, distribution=None):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            wrapper = root / 'gradle/wrapper'
            wrapper.mkdir(parents=True)
            (wrapper / 'gradle-wrapper.jar').write_bytes(jar)
            checksum = pin if pin is not None else hashlib.sha256(jar).hexdigest()
            (wrapper / 'gradle-wrapper.jar.sha256').write_text(checksum + '\n')
            (wrapper / 'gradle-wrapper.properties').write_text(distribution or (
                'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.14.9-bin.zip\n'
                'distributionSha256Sum=' + 'a' * 64 + '\n'))
            module = (Path(__file__).parents[1] / 'scripts/gradle-wrapper.mjs').as_uri()
            code = f'import {{ verifyGradleWrapper }} from {json.dumps(module)}; verifyGradleWrapper(process.argv[1]);'
            return subprocess.run(['node', '--input-type=module', '-e', code, str(root)], capture_output=True, text=True, timeout=10)

    def test_reviewed_wrapper_and_distribution_pins_are_accepted(self):
        self.assertEqual(self.verify_fixture().returncode, 0)
        module = (Path(__file__).parents[1] / 'scripts/gradle-wrapper.mjs').as_uri()
        code = f'''import {{ gradleInvocation }} from {json.dumps(module)};
            const [platform, root, javaHome, ...args] = process.argv.slice(1);
            console.log(JSON.stringify(gradleInvocation(root, javaHome, args, platform)));'''
        for platform in ('linux', 'darwin', 'win32'):
            with self.subTest(platform=platform):
                windows = platform == 'win32'
                root = r'C:\Game Projects\Slimewar\android' if windows else '/Game Projects/Slimewar/android'
                java = r'C:\Program Files\Java\jdk-21' if windows else '/opt/jdk-21'
                args = ['-Dorg.gradle.java.home=' + java, '-p', root, '--no-daemon', 'assembleDebug']
                invocation = subprocess.check_output(
                    ['node', '--input-type=module', '-e', code, platform, root, java, *args], text=True, timeout=10)
                expected = {'command': root + '/gradlew', 'args': args}
                if windows:
                    expected = {'command': java + r'\bin\java.exe',
                                'args': ['-Xms64m', '-Xmx64m', '-Dorg.gradle.appname=gradlew', '-jar',
                                         root + r'\gradle\wrapper\gradle-wrapper.jar', *args]}
                self.assertEqual(json.loads(invocation), expected)

    def test_modified_wrapper_is_rejected_before_execution(self):
        result = self.verify_fixture(jar=b'changed wrapper fixture', pin=hashlib.sha256(b'reviewed wrapper fixture').hexdigest())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('does not match its reviewed pin', result.stderr)

    def test_missing_integrity_or_unofficial_distribution_is_rejected(self):
        for properties in (
            'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.14.9-bin.zip\n',
            'distributionUrl=http\\://services.gradle.org/distributions/gradle-8.14.9-bin.zip\ndistributionSha256Sum=' + 'a' * 64 + '\n',
            'distributionUrl=https\\://example.invalid/gradle-8.14.9-bin.zip\ndistributionSha256Sum=' + 'a' * 64 + '\n',
        ):
            with self.subTest(properties=properties):
                result = self.verify_fixture(distribution=properties)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('official HTTPS Gradle distribution', result.stderr)

    def test_duplicate_or_escaped_property_key_is_rejected(self):
        valid = ('distributionUrl=https\\://services.gradle.org/distributions/gradle-8.14.9-bin.zip\n'
                 'distributionSha256Sum=' + 'a' * 64 + '\n')
        for override in (
            'distributionPath=wrapper/dists\\\n',
            'distributionUrl=https\\://example.invalid/unreviewed.zip\n',
            'distributio\\u006eUrl=https\\://example.invalid/unreviewed.zip\n',
        ):
            with self.subTest(override=override):
                result = self.verify_fixture(distribution=valid + override)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('unique canonical keys', result.stderr)


class AdvisoryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        (self.root / 'build.txt').write_text('sample:tool:2.0.Final\n')
        (self.root / 'app.lock').write_text(
            'sample:app:1.0=debugRuntimeClasspath,debugUnitTestRuntimeClasspath\n'
            'sample:test:1.1=debugUnitTestRuntimeClasspath\n'
        )

    def check(self, records):
        import sys
        with zipfile.ZipFile(self.root / 'fixtures.zip', 'w') as archive:
            for index, record in enumerate(records):
                archive.writestr(f'{index}.json', json.dumps(record))
        audit = Path(__file__).resolve().parents[1] / 'scripts/audit-android.py'
        return subprocess.run([sys.executable, str(audit), 'fixtures.zip', 'build.txt', 'app.lock', '--check'],
                              cwd=self.root, capture_output=True, text=True, timeout=10)

    def test_build_interval_includes_start_excludes_fixed_and_ignores_withdrawn(self):
        def advisory(identifier, start, fixed):
            return {'id': identifier, 'affected': [
                {'package': {'ecosystem': 'Maven', 'name': 'sample:tool'},
                 'ranges': [{'type': 'ECOSYSTEM', 'events': [{'introduced': start}, {'fixed': fixed}]}]}
            ]}
        old = advisory('old', '0', '2.0.0')
        current = advisory('current', '2.0', '2.1')
        result = self.check([old, current])
        self.assertEqual(result.returncode, 1)
        report = json.loads(result.stdout)
        self.assertEqual([f['id'] for f in report['scopes']['build']['findings']], ['current'])
        current['withdrawn'] = '2026-01-01T00:00:00Z'
        self.assertEqual(self.check([old, current]).returncode, 0)

    def test_runtime_and_test_coordinates_are_distinct(self):
        record = {'id': 'sample', 'affected': [
            {'package': {'ecosystem': 'Maven', 'name': 'sample:app'}, 'versions': ['1.0']},
            {'package': {'ecosystem': 'Maven', 'name': 'sample:test'}, 'versions': ['1.1']},
        ]}
        result = self.check([record])
        self.assertEqual(result.returncode, 1)
        scopes = json.loads(result.stdout)['scopes']
        self.assertEqual(scopes['runtime']['coordinates'], ['sample:app:1.0'])
        self.assertEqual(scopes['unitTest']['coordinates'], ['sample:test:1.1'])
        self.assertEqual([scopes[k]['advisories'] for k in ('build', 'runtime', 'unitTest')], [0, 1, 1])

    def test_incomplete_or_unsupported_advisories_do_not_report_clean(self):
        incomplete = {'id': 'unknown', 'affected': [
            {'package': {'ecosystem': 'Maven', 'name': 'sample:app'}, 'ranges': [{'type': 'GIT', 'events': []}]}
        ]}
        for records in ([], [{}], [{'id': 'unrelated'}], [incomplete]):
            with self.subTest(records=records):
                result = self.check(records)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, '')


if __name__ == '__main__':
    unittest.main()
