# Hardline

Hardline is a small BitTorrent desktop client. Apple Silicon macOS is the supported release target. An experimental Windows x64 ZIP is also published, but it has not been run on a Windows machine and is not a supported release. Transfers run in the application process using librqbit.

## Install

On Apple Silicon macOS 11 or later:

```sh
brew install --cask felipepkgs/hardline/hardline
```

To install without Homebrew, download `Hardline.app.zip` from the [latest release](https://github.com/felipepkgs/hardline/releases/latest), open it, and move `Hardline.app` into Applications. The app is ad-hoc signed and not notarized, so macOS may require Control-click → Open the first time.

Upgrade with `brew upgrade --cask felipepkgs/hardline/hardline`. Uninstalling keeps the queue and settings; use `brew uninstall --cask --zap felipepkgs/hardline/hardline` to remove them too. Downloaded files are kept. Releases and downloads are also available from the [Hardline site](https://felipepkgs.github.io/hardline/).

The experimental Windows x64 ZIP contains `Hardline.exe` and a setup note. It requires Windows 10 version 1709 or later (or Windows 11) and the Microsoft Edge WebView2 Runtime; the runtime is not bundled. If it is missing, Hardline shows an install link at launch. Windows runtime behavior has not been verified.

## Versioning and releases

The release workflow runs on pushes to `main` and from Actions → Release → Run workflow. It checks the version in `Cargo.toml` and synchronizes Tauri and `Cargo.lock`. If that version has already been released, it increments the patch number and commits the synchronized version files. To choose a minor or major release, set the desired version in `Cargo.toml` and push it before that version has a release tag.

The workflow validates the project, builds the Apple Silicon app and Windows ZIP, tags the release, and uploads both assets. To update the separate Homebrew tap automatically, configure the `HOMEBREW_TAP_TOKEN` Actions secret with a fine-grained token limited to `felipepkgs/homebrew-hardline` and `Contents: read and write`. Without it, the release still publishes and the tap needs a manual checksum/version update.

## Requirements

- macOS 11 or later, Apple Silicon
- Rust stable toolchain
- Tauri 2 system prerequisites: Xcode Command Line Tools and the macOS WebKit framework
- Node.js and npm only when rebuilding the packaged app

## Run and build

```sh
npx --yes @tauri-apps/cli@2 dev
cargo test
cargo fmt --check
cargo clippy --all-targets -- -D warnings
npx --yes @tauri-apps/cli@2 build --bundles app
```

The release app is written to `target/release/bundle/macos/Hardline.app`. The verified arm64 build on macOS 27.3 was 16.86 MiB. It uses ad-hoc signing. Apple notarization requires Developer ID credentials and was not run.

For frontend checks, install the local test tools and run:

```sh
npm install --prefix target/qa --no-audit --no-fund @tauri-apps/cli@2 playwright-core
node tests/frontend.cjs
```

The browser check needs Google Chrome installed. It exercises the rendered UI with mock Rust commands. The Rust loopback test uses only temporary directories, a local tracker and local peers.

## Features

- Add magnet links with the Add button, paste with Command-V on macOS or Ctrl-V on Windows, drop links, or import `.torrent` files.
- Change the remembered theme, download folder, new-torrent seeding default and completion notification preference in Settings.
- Toggle seeding for individual downloads. Completed downloads stay marked complete.
- Reveal files or remove a torrent while keeping its files. Delete uses Trash or Recycle Bin for files the app can verify it created exclusively.
- Close the macOS window to leave the app and its transfers running. Reopen Hardline from the Dock. Quit Hardline to stop the session.

## Screenshots

The [screenshot gallery](docs/screenshots/README.md) includes the Directive, Finch, and Construct themes. The queue items and download folder shown are sample data.

![Hardline desktop queue in the default Directive theme](docs/screenshots/directive-desktop.png)

## Verification

On arm64 macOS 27.3:

- `cargo test --locked`: passed two tests, including a two-torrent local transfer, magnet and `.torrent` ingestion, duplicate prevention, pause/resume, saved seeding, a completed torrent serving a second local peer after restart, deletion and preservation of a neighboring file.
- `cargo clippy --locked --all-targets -- -D warnings`: passed.
- `cargo fmt --check`: passed.
- `node tests/frontend.cjs`: passed all three themes at 390 and 900 px, bundled image loading, aligned progress bars, focus retention, hint cycling with reduced motion, and seeding controls.
- Release bundle: arm64, 16.86 MiB, ad-hoc signed. No notarization.
- Windows, notification delivery/clicks through macOS Notification Center, Dock reopening, idle memory, and archive/icon appearance on a real display have not been independently measured.

See [HARDLINE.md](HARDLINE.md) for the product requirements and [HANDOFF.md](HANDOFF.md) for implementation notes.
