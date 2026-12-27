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

Iterate on a local branch. Publish only after explicit release approval. Run Actions → Release → Run workflow on `main` after approval. It checks the version in `Cargo.toml` and synchronizes Tauri and `Cargo.lock`. If that version has already been released, it increments the patch number and commits the synchronized version files. To choose a minor or major release, set the desired version in `Cargo.toml` and push it before that version has a release tag.

The workflow validates the project, builds the Apple Silicon app and Windows ZIP, tags the release, and uploads both assets. To update the separate Homebrew tap automatically, configure the `HOMEBREW_TAP_TOKEN` Actions secret with a fine-grained token limited to `felipepkgs/homebrew-hardline` and `Contents: read and write`. The workflow compares both published ZIPs with the build artifacts and verifies the remote cask version and checksum. A missing token fails the tap step after publication.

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

The release app is written to `target/release/bundle/macos/Hardline.app`. It uses ad-hoc signing. Apple notarization requires Developer ID credentials and was not run.

For frontend checks, install the local test tools and run:

```sh
npm install --prefix target/qa --no-audit --no-fund @tauri-apps/cli@2 playwright-core
node tests/frontend.cjs
node tests/benchmark.cjs
```

The browser check needs Google Chrome installed. It exercises the rendered UI with mock Rust commands. The Rust loopback test uses only temporary directories, a local tracker and local peers.

## Features

- Add magnet links with the Add button, paste with Command-V on macOS or Ctrl-V on Windows, drop links, or import `.torrent` files.
- Multi-file torrents select all files automatically after 45 seconds by default. Open the row marked **Choose files** to select a subset before then. Turn automatic selection off in Settings to wait for a manual choice. Search by folder or file name; bulk selection affects only matching files while searching. Skipped files can appear as placeholders or contain shared pieces.
- Use the pause and speedometer buttons beside **Transfer queue** to pause all or toggle slow mode. Resuming leaves individually paused downloads alone. Slow mode caps downloads at 512 KiB/s and uploads at 128 KiB/s until restart, respecting lower settings.
- Use the row menu to change priority, download now or inspect peers, connected seeds, destination and share ratio. The Dock reports combined progress for active downloads on macOS.
- Set global speed limits, seed minutes and share ratio in Settings. Zero disables each limit. Ratio uses uploaded bytes divided by selected size. The first seeding limit reached stops seeding.
- Open an associated magnet or torrent and confirm it in Hardline. On Windows, optionally run `./scripts/register-windows.ps1 -Executable C:\Apps\Hardline\hardline.exe` with your extracted executable path, then choose Hardline in Default apps. Register again if you move the executable.
- Choose Liquid Glass (default), Directive, Finch or Construct in Settings. Adjust Glass opacity without dimming text or controls.
- Set a folder for new downloads, default seeding and completion notifications. Existing downloads keep their destinations.
- Choose 64 peers per torrent (default) or 128. Higher limits can exhaust open files and sockets. Restart Hardline to apply a new limit to existing transfers.
- Toggle seeding for individual downloads. Completed downloads stay marked complete.
- Reveal files or remove a torrent while keeping its files. Delete uses Trash or Recycle Bin for files the app can verify it created exclusively.
- Close the macOS window to leave the app and its transfers running. Reopen Hardline from the Dock. Quit Hardline to stop the session.

## Screenshots

The [screenshot gallery](docs/screenshots/README.md) includes Liquid Glass, Directive, Finch, Construct and Settings. The queue items and download folder shown are sample data.

![Hardline desktop queue in the default Liquid Glass theme](docs/screenshots/hardline-current-liquidglass.png)

## Verification

Run the local checks above and `python3 -m unittest tests.test_release_version`. The frontend suite uses fixture data. Native glass, notification clicks, Dock reopening and Windows behavior require platform checks. See [HARDLINE.md](HARDLINE.md) for requirements and [HANDOFF.md](HANDOFF.md) for implementation notes.
