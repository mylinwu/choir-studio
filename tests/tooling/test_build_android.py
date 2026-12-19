"""Android 打包脚本回归：签名预检、固定指纹与旧版本清理边界。"""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('choir_android', ROOT / 'scripts/build-android.py')
android = importlib.util.module_from_spec(spec)
spec.loader.exec_module(android)


class AndroidBuildTests(unittest.TestCase):
    def test_pinned_fingerprint_is_sha256(self):
        pinned = json.loads((ROOT / 'scripts/android-signing.json').read_text(encoding='utf-8'))['certificateSha256']
        self.assertRegex(android.normalize(pinned), r'^[0-9a-f]{64}$')

    def test_properties_and_fingerprint_format(self):
        values = android.parse_properties('# 注释\nstoreFile=C:/a b/k.jks\nkeyAlias = choir\n\n')
        self.assertEqual(values, {'storeFile': 'C:/a b/k.jks', 'keyAlias': 'choir'})
        self.assertEqual(android.normalize('DF:96:B6'), 'df96b6')

    def test_missing_keystore_properties_refuses_unsigned_build(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(android, 'ANDROID', Path(temp)):
            with self.assertRaisesRegex(RuntimeError, '未签名'):
                android.keystore_fingerprint({})

    def test_incomplete_keystore_properties_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(android, 'ANDROID', Path(temp)):
            (Path(temp) / 'keystore.properties').write_text('storeFile=x\n', encoding='utf-8')
            with self.assertRaisesRegex(RuntimeError, 'storePassword'):
                android.keystore_fingerprint({})

    def test_prune_keeps_newest_versions_and_other_platform_dirs(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(android, 'ROOT', Path(temp)):
            releases = Path(temp) / 'release'
            for version in ('0.2.9', '0.2.10', '0.2.11'):
                (releases / version / 'android').mkdir(parents=True)
                (releases / version / 'android' / 'a.apk').write_bytes(b'x')
            (releases / '0.2.9' / 'Windows-x64').mkdir()
            android.prune(2)
            self.assertFalse((releases / '0.2.9' / 'android').exists())
            self.assertTrue((releases / '0.2.9' / 'Windows-x64').exists())
            self.assertTrue((releases / '0.2.10' / 'android').exists())
            self.assertTrue((releases / '0.2.11' / 'android').exists())


if __name__ == '__main__':
    unittest.main()
