#!/usr/bin/env python3
"""Keep release versions in Cargo, Tauri and Cargo.lock synchronized."""
import argparse
import json
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def release_version(tag_exists: bool) -> str:
    cargo_path = ROOT / "Cargo.toml"
    config_path = ROOT / "tauri.conf.json"
    lock_path = ROOT / "Cargo.lock"
    version = tomllib.loads(cargo_path.read_text())["package"]["version"]
    if tag_exists:
        major, minor, patch = (int(part) for part in version.split("."))
        version = f"{major}.{minor}.{patch + 1}"

    cargo, count = re.subn(
        r'(?m)^version = "[^"]+"$', f'version = "{version}"',
        cargo_path.read_text(), count=1,
    )
    if count != 1:
        raise SystemExit("Cannot update Cargo.toml package version")
    cargo_path.write_text(cargo)

    config = json.loads(config_path.read_text())
    config["version"] = version
    config_path.write_text(json.dumps(config, indent=2) + "\n")

    pattern = r'(\[\[package\]\]\nname = "hardline"\nversion = ")[^"]+(")'
    lock, count = re.subn(pattern, rf"\g<1>{version}\g<2>", lock_path.read_text(), count=1)
    if count != 1:
        raise SystemExit("Cannot update Cargo.lock package version")
    lock_path.write_text(lock)
    return version


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag-exists", action="store_true")
    print(release_version(parser.parse_args().tag_exists))
