import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).parents[1] / "scripts" / "release_version.py"
SPEC = importlib.util.spec_from_file_location("release_version", SCRIPT)
release_version = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release_version)


class ReleaseVersionTests(unittest.TestCase):
    def run_version(self, version, tag_exists):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "Cargo.toml").write_text(
                f'[package]\nname = "hardline"\nversion = "{version}"\n'
            )
            (root / "tauri.conf.json").write_text('{"version":"0.1.0"}')
            (root / "Cargo.lock").write_text(
                f'[[package]]\nname = "hardline"\nversion = "{version}"\n'
            )
            original = release_version.ROOT
            release_version.ROOT = root
            try:
                output = release_version.release_version(tag_exists)
                config = json.loads((root / "tauri.conf.json").read_text())
                lock = (root / "Cargo.lock").read_text()
                self.assertEqual(config["version"], output)
                self.assertIn(f'version = "{output}"', lock)
                return output
            finally:
                release_version.ROOT = original

    def test_keeps_unreleased_manual_version(self):
        self.assertEqual(self.run_version("0.4.0", False), "0.4.0")

    def test_bumps_patch_after_release(self):
        self.assertEqual(self.run_version("0.4.9", True), "0.4.10")


if __name__ == "__main__":
    unittest.main()
