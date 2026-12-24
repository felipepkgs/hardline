use super::*;
use librqbit::{CreateTorrentOptions, ListenerOptions, SessionOptions};
use std::{net::SocketAddr, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    time::{sleep, timeout},
};

#[test]
fn queue_save_error_does_not_blame_file_limits_for_missing_folder() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let missing = tmp.path().join("unavailable").join("queue.json");
    let issue = explain_error(&atomic(&missing, b"state").unwrap_err());
    assert!(issue.details.contains("unavailable"));
    assert!(!issue.details.contains("open-file limit"));
    Ok(())
}

#[test]
fn explains_common_torrent_failures() {
    #[cfg(unix)]
    assert!(
        explain_error(&std::io::Error::from_raw_os_error(24).into())
            .summary
            .contains("peer limit")
    );
    for (kind, expected) in [
        (std::io::ErrorKind::NotFound, "Reconnect"),
        (std::io::ErrorKind::PermissionDenied, "Access denied"),
        (std::io::ErrorKind::StorageFull, "Disk full"),
    ] {
        let error = anyhow::Error::new(std::io::Error::from(kind)).context("test path");
        let issue = explain_error(&error);
        assert!(issue.summary.contains(expected));
        assert!(issue.details.contains("test path"));
    }
}

async fn local_session(root: &Path, trackers: bool) -> Result<Arc<Session>> {
    fs::create_dir_all(root)?;
    Session::new_with_opts(
        root.to_owned(),
        SessionOptions {
            dht: None,
            disable_local_service_discovery: true,
            disable_trackers: !trackers,
            ipv4_only: true,
            listen: Some(ListenerOptions {
                listen_addr: "127.0.0.1:0".parse()?,
                ipv4_only: true,
                ..Default::default()
            }),
            ..Default::default()
        },
    )
    .await
}

// Every announce returns only the fixture seeder. No public swarm or tracker is used.
async fn tracker(peer: SocketAddr) -> Result<String> {
    let socket = TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}/announce", socket.local_addr()?);
    tokio::spawn(async move {
        while let Ok((mut conn, _)) = socket.accept().await {
            let mut buf = [0u8; 4096];
            if conn.read(&mut buf).await.is_err() {
                continue;
            }
            let mut body = b"d8:intervali1e5:peers6:".to_vec();
            body.extend([127, 0, 0, 1]);
            body.extend(peer.port().to_be_bytes());
            body.push(b'e');
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = conn.write_all(header.as_bytes()).await;
            let _ = conn.write_all(&body).await;
        }
    });
    Ok(url)
}

async fn finish(q: &Queue) -> Result<()> {
    timeout(Duration::from_secs(40), async {
        loop {
            q.tick().await?;
            let snapshot = q.snapshot().await;
            let rows = snapshot.items;
            assert!(
                rows.iter()
                    .filter(|row| row.status == "Downloading")
                    .count()
                    <= snapshot.settings.downloads
            );
            for row in &rows {
                ensure!(row.error.is_none(), "{}: {:?}", row.name, row.error);
            }
            if rows.len() == 2 && rows.iter().all(|r| r.done) {
                q.tick().await?;
                return Ok(());
            }
            sleep(Duration::from_millis(100)).await;
        }
    })
    .await
    .context("Timed out waiting for downloads")?
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn loopback_transfer_restore_upload_and_removal() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().canonicalize()?;
    let source = root.join("source");
    let dest = root.join("downloads");
    let data = root.join("state");
    let seeder = local_session(&source, false).await?;
    let tracker = tracker(seeder.listen_addr().unwrap()).await?;
    let mut torrents = vec![];
    for (name, byte) in [("first.zip", 71), ("second.mp4", 83)] {
        let path = source.join(name);
        fs::write(&path, vec![byte; 256 * 1024])?;
        let (torrent, handle) = seeder
            .create_and_serve_torrent(
                &path,
                CreateTorrentOptions {
                    trackers: vec![tracker.clone()],
                    piece_length: Some(16384),
                    ..Default::default()
                },
            )
            .await?;
        timeout(Duration::from_secs(5), handle.wait_until_completed()).await??;
        torrents.push(torrent);
    }
    let ids: Vec<_> = torrents.iter().map(|t| t.info_hash().as_string()).collect();
    let file = root.join("import.torrent");
    fs::write(&file, torrents[1].as_bytes()?)?;
    let q = Queue::open(
        data.clone(),
        dest.clone(),
        local_session(&dest, true).await?,
    )
    .await?;
    let mut settings = q.snapshot().await.settings;
    assert!(!settings.seed && settings.notify);
    settings.notify = false;
    let mut invalid = settings.clone();
    invalid.peer_limit = 100;
    assert!(q.settings(invalid).await.is_err());
    for opacity in [59, 101] {
        let mut invalid = settings.clone();
        invalid.opacity = opacity;
        assert!(q.settings(invalid).await.is_err());
    }
    assert_eq!(settings.downloads, 3);
    settings.downloads = 0;
    assert!(q.settings(settings.clone()).await.is_err());
    settings.downloads = 1;
    settings.opacity = 93;
    settings.peer_limit = 128;
    q.settings(settings.clone()).await?;
    q.add(torrents[0].as_magnet().to_string()).await?;
    q.action(ids[0].clone(), "pause").await?;
    assert!(q.snapshot().await.items[0].paused);
    q.action(ids[0].clone(), "resume").await?;
    settings.seed = true;
    let second = root.join("other-destination");
    fs::create_dir(&second)?;
    settings.folder = second.clone();
    q.settings(settings).await?;
    q.add(file.to_string_lossy().into()).await?;
    assert_eq!(
        q.add(torrents[1].as_magnet().to_string()).await?,
        AddOutcome::Duplicate
    );
    fs::remove_file(file)?;
    finish(&q).await?;
    assert_eq!(fs::read(dest.join("first.zip"))?, vec![71; 256 * 1024]);
    assert_eq!(fs::read(second.join("second.mp4"))?, vec![83; 256 * 1024]);
    q.action(ids[0].clone(), "seed").await?;
    q.action(ids[0].clone(), "unseed").await?;
    q.session.stop().await;
    drop(q);
    seeder.stop().await;
    let detached = root.join("detached");
    fs::rename(&second, &detached)?;
    let q = Queue::open(
        data.clone(),
        dest.clone(),
        local_session(&dest, true).await?,
    )
    .await?;
    assert_eq!(q.snapshot().await.settings.opacity, 93);
    timeout(Duration::from_secs(5), async {
        loop {
            let snapshot = q.snapshot().await;
            if let Some(issue) = &snapshot.items[0].error {
                assert!(issue.summary.contains("Reconnect"));
                assert!(issue.details.contains("other-destination"));
                break;
            }
            sleep(Duration::from_millis(30)).await;
        }
    })
    .await?;
    let mut missing = std::collections::HashSet::new();
    q.recover_drives(&mut missing).await;
    fs::rename(detached, &second)?;
    q.recover_drives(&mut missing).await;
    let stored = fs::read(data.join("queue.json"))?;
    finish(&q).await?;
    assert_eq!(
        stored,
        fs::read(data.join("queue.json"))?,
        "recheck must not create a new completion"
    );
    let remote = root.join("remote");
    let peer = local_session(&remote, false).await?;
    let mut handles = vec![];
    for t in &torrents {
        let response = peer
            .add_torrent(
                AddTorrent::from_bytes(t.as_bytes()?),
                Some(AddTorrentOptions {
                    initial_peers: Some(vec![q.session.listen_addr().unwrap()]),
                    ..Default::default()
                }),
            )
            .await?;
        handles.push(response.into_handle().unwrap());
    }
    timeout(Duration::from_secs(60), handles[1].wait_until_completed())
        .await
        .context("Enabled row did not upload")??;
    assert_eq!(handles[0].stats().progress_bytes, 0);
    assert!(q.state.lock().await.handles[&ids[0]].is_paused());
    fs::write(second.join("neighbor"), b"keep")?;
    q.action(ids[0].clone(), "forget").await?;
    q.action(ids[1].clone(), "trash").await?;
    assert!(dest.join("first.zip").exists());
    assert!(!second.join("second.mp4").exists());
    assert_eq!(fs::read(second.join("neighbor"))?, b"keep");
    assert!(q.snapshot().await.items.is_empty());
    peer.stop().await;
    q.session.stop().await;
    Ok(())
}

#[tokio::test]
async fn migrates_saved_settings_to_liquid_glass_and_64_peers() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let data = tmp.path().join("state");
    let folder = tmp.path().join("downloads");
    fs::create_dir_all(&data)?;
    fs::create_dir_all(&folder)?;
    let old = serde_json::json!({
        "version": 1,
        "settings": {
            "folder": folder.clone(),
            "theme": "finch",
            "seed": true,
            "notify": false
        },
        "items": [{
            "id": "saved-item",
            "magnet": null,
            "name": "Saved torrent",
            "root": folder.clone(),
            "output": null,
            "files": [],
            "kind": "Archive",
            "seed": false,
            "paused": true,
            "completed": false,
            "removing": true
        }]
    });
    fs::write(data.join("queue.json"), serde_json::to_vec(&old)?)?;

    let session = local_session(&folder, false).await?;
    let q = Queue::open(data.clone(), folder, session).await?;
    let settings = q.snapshot().await.settings;
    assert_eq!(settings.theme, Theme::LiquidGlass);
    assert_eq!(settings.opacity, 85);
    assert_eq!(settings.peer_limit, DEFAULT_PEER_LIMIT);
    assert!(settings.seed);
    assert!(!settings.notify);
    assert_eq!(q.snapshot().await.items.len(), 1);
    assert_eq!(
        serde_json::from_slice::<Store>(&fs::read(data.join("queue.json"))?)?.version,
        2
    );
    q.session.stop().await;
    Ok(())
}
