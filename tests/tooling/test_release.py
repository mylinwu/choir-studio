"""发布流程回归：版本同步、失败回退、成品校验与清理边界。"""
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('choir_release', ROOT / 'scripts/release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='choir-release-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.app = self.root / 'apps/desktop'
        for name in release.VERSION_FILES:
            dest = self.app / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / 'apps/desktop' / name, dest)
        self.version = release.current_version(self.root)
        self.engine = self.root / 'engines/audiveris/manifest.json'
        self.engine.parent.mkdir(parents=True)
        self.engine.write_text('{"version":"5.11.0"}', encoding='utf-8')

    def files(self, root):
        return [self.app / n for n in release.VERSION_FILES] + [self.engine]

    def publish_fixture(self, version, date, platform='windows'):
        folder = self.root / 'release' / version / (date + '-' + platform)
        folder.mkdir(parents=True)
        (folder / 'portable.zip').write_bytes(b'fixture')
        release.finalize(folder, {'schema': release.SCHEMA, 'version': version,
                                 'created_at': date, 'platform': platform})
        return folder

    def test_version_bumps_and_explicit_version(self):
        self.assertEqual(release.next_version('1.2.9'), '1.2.10')
        self.assertEqual(release.next_version('1.2.9', 'minor'), '1.3.0')
        self.assertEqual(release.next_version('1.2.9', 'major'), '2.0.0')
        self.assertEqual(release.next_version('1.2.9', explicit='1.4.0'), '1.4.0')
        for invalid in ['1.2.9', '1.2.8', 'broken', '1.3.0/../../outside']:
            with self.assertRaises(ValueError):
                release.next_version('1.2.9', explicit=invalid)

    def test_mac_entry_uses_utf8_and_lf(self):
        data = (ROOT / 'scripts/build-mac.sh').read_bytes()
        self.assertNotIn(b'\r', data, 'Bash 脚本必须使用 LF，避免 Windows 换行破坏参数')
        self.assertTrue(data.startswith(b'#!/bin/bash\n'))
        data.decode('utf-8')

    def test_version_sync_preserves_dependency_versions(self):
        before = release.read_json(self.app / 'package-lock.json')['packages']['node_modules/vue']['version']
        release.set_version(self.root, '9.8.7')
        self.assertEqual(release.current_version(self.root), '9.8.7')
        self.assertEqual(release.read_json(self.app / 'package-lock.json')['packages']['node_modules/vue']['version'], before)

    def test_inconsistent_versions_are_rejected(self):
        config = self.app / 'package.json'
        data = release.read_json(config)
        data['version'] = '99.0.0'
        release.write_json(config, data)
        with self.assertRaises(RuntimeError):
            release.current_version(self.root)

    def test_checksum_detects_tampering_and_extra_files(self):
        folder = self.publish_fixture('1.0.0', '2026-01-01')
        self.assertEqual(release.verify(folder)['version'], '1.0.0')
        (folder / 'unknown.txt').write_text('extra')
        with self.assertRaisesRegex(RuntimeError, '未列入'):
            release.verify(folder)
        (folder / 'unknown.txt').unlink()
        (folder / 'portable.zip').write_bytes(b'changed')
        with self.assertRaisesRegex(RuntimeError, '校验失败'):
            release.verify(folder)

    def test_path_escape_is_rejected(self):
        parent = self.root / 'release'
        parent.mkdir()
        for path in [parent, self.root, parent / '../outside']:
            with self.assertRaises(RuntimeError):
                release.remove_generated(path, parent)

    def test_nested_directory_link_is_rejected(self):
        parent = self.root / 'release'
        folder = parent / 'old'
        folder.mkdir(parents=True)
        outside = self.root / 'outside'
        outside.mkdir()
        link = folder / 'link'
        try:
            link.symlink_to(outside, target_is_directory=True)
            self.addCleanup(link.unlink)
        except OSError:
            # Windows junction 无需 symlink 权限，同样要被清理边界拒绝。
            try:
                import _winapi
                _winapi.CreateJunction(str(outside), str(link))
                self.addCleanup(link.rmdir)
            except (ImportError, OSError):
                self.skipTest('当前系统无法创建目录链接')
        with self.assertRaises(RuntimeError):
            release.remove_generated(folder, parent)
        self.assertTrue(outside.exists())

    def test_retention_keeps_current_and_other_platforms(self):
        old = self.publish_fixture('1.0.0', '2026-01-01')
        mac = self.publish_fixture('1.0.0', '2026-01-01', 'macos')
        middle = self.publish_fixture('1.0.1', '2026-01-02')
        current = self.publish_fixture('1.0.2', '2026-01-03')
        release.prune_releases(self.root, current, 2)
        self.assertFalse(old.exists())
        self.assertTrue(middle.exists())
        self.assertTrue(mac.exists())
        self.assertTrue(current.exists())

    def test_keep_all_does_not_remove_legacy(self):
        old = self.publish_fixture('1.0.0', '2026-01-01')
        current = self.publish_fixture('1.0.1', '2026-01-02')
        legacy = self.root / 'release/Windows'
        legacy.mkdir()
        release.prune_releases(self.root, current, 0)
        self.assertTrue(old.exists())
        self.assertTrue(legacy.exists())

    def test_legacy_cleanup_preserves_examples_and_unknown_files(self):
        current = self.publish_fixture('1.0.1', '2026-01-02')
        legacy = self.root / 'release/0.2.0/Windows/Audiveris'
        legacy.mkdir(parents=True)
        (legacy / 'runtime.bin').write_bytes(b'old')
        example = self.root / 'release/示例/user-score.zip'
        example.parent.mkdir()
        example.write_bytes(b'keep')
        unknown = self.root / 'release/notes.txt'
        unknown.write_text('keep')
        unknown_zip = self.root / 'release/ChoirStudio-personal.zip'
        unknown_zip.write_bytes(b'keep')
        known_zip = self.root / 'release/ChoirStudio-0.2.0-Source.zip'
        known_zip.write_bytes(b'old')
        release.prune_releases(self.root, current, 1)
        self.assertFalse(legacy.exists())
        self.assertTrue(example.exists())
        self.assertTrue(unknown.exists())
        self.assertTrue(unknown_zip.exists())
        self.assertFalse(known_zip.exists())

    def test_current_corruption_blocks_cleanup(self):
        old = self.publish_fixture('1.0.0', '2026-01-01')
        current = self.publish_fixture('1.0.1', '2026-01-02')
        (current / 'portable.zip').write_bytes(b'broken')
        with self.assertRaises(RuntimeError):
            release.prune_releases(self.root, current, 1)
        self.assertTrue(old.exists())

    def test_lock_rejects_concurrent_publisher(self):
        with release.release_lock(self.root):
            with self.assertRaises(RuntimeError):
                with release.release_lock(self.root):
                    self.fail('并发发布不应获得锁')
        self.assertFalse((self.root / '.artifacts/release.lock').exists())

    def test_build_failure_rolls_back_versions_and_preserves_previous_release(self):
        old = self.publish_fixture('0.0.1', '2026-01-01')
        originals = {p: p.read_bytes() for p in self.files(self.root)}
        with patch.object(release, 'git', return_value='abc1234'), patch.object(release, 'source_files', self.files), \
                patch.object(release, 'build', side_effect=RuntimeError('模拟构建失败')):
            with self.assertRaisesRegex(RuntimeError, '模拟构建失败'):
                release.main(['--platform', 'web'], root=self.root)
        for p, content in originals.items():
            self.assertEqual(p.read_bytes(), content)
        self.assertTrue(old.exists())
        self.assertEqual(list((self.root / '.artifacts/staging').iterdir()), [])
        self.assertFalse((self.root / '.artifacts/release.lock').exists())

    def test_full_workflow_source_matches_bumped_version(self):
        def fake_build(root, stage, version, args):
            (stage / 'fixture.txt').write_text(version, encoding='utf-8')
            return {'frontend': 'passed'}
        with patch.object(release, 'git', return_value='abc1234'), patch.object(release, 'source_files', self.files), \
                patch.object(release, 'build', side_effect=fake_build):
            release.main(['--platform', 'web'], root=self.root)
        version = release.next_version(self.version)
        folder = next((self.root / 'release' / version).iterdir())
        self.assertEqual(release.verify(folder)['version'], version)
        with zipfile.ZipFile(folder / 'Source' / f'ChoirStudio-{version}-Source.zip') as z:
            self.assertEqual(json.loads(z.read('apps/desktop/package.json'))['version'], version)

    def test_dry_run_has_no_side_effects(self):
        with patch.object(release, 'git', return_value='abc1234'):
            release.main(['--platform', 'web', '--dry-run'], root=self.root)
        self.assertEqual(release.current_version(self.root), self.version)
        self.assertFalse((self.root / '.artifacts').exists())

    def test_source_snapshot_includes_untracked_and_excludes_artifacts(self):
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        (self.root / 'new-script.py').write_text('print("中文")', encoding='utf-8')
        (self.root / 'release').mkdir()
        (self.root / 'release/file.exe').write_bytes(b'generated')
        names = [p.relative_to(self.root).as_posix() for p in release.source_files(self.root)]
        self.assertIn('new-script.py', names)
        self.assertNotIn('release/file.exe', names)


if __name__ == '__main__':
    unittest.main()
