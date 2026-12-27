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
    assert!(settings.auto_select_all);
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
    q.control("pause_all").await?;
    assert!(q.snapshot().await.suspended);
    q.control("resume_all").await?;
    assert!(q.snapshot().await.items[0].paused);
    q.control("slow").await?;
    assert!(q.snapshot().await.settings.slow);
    assert_eq!(
        q.session.ratelimits.get_download_bps().unwrap().get(),
        512 * 1024
    );
    assert_eq!(
        q.session.ratelimits.get_upload_bps().unwrap().get(),
        128 * 1024
    );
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
    assert_eq!(q.snapshot().await.items[0].id, ids[0]);
    q.action(ids[1].clone(), "up").await?;
    assert_eq!(q.snapshot().await.items[0].id, ids[1]);
    q.action(ids[1].clone(), "down").await?;
    assert_eq!(q.snapshot().await.items[0].id, ids[0]);
    q.action(ids[1].clone(), "now").await?;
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
    assert!(!q.snapshot().await.settings.slow);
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
    assert!(settings.auto_select_all);
    assert_eq!(q.snapshot().await.items.len(), 1);
    assert_eq!(
        serde_json::from_slice::<Store>(&fs::read(data.join("queue.json"))?)?.version,
        2
    );
    q.session.stop().await;
    Ok(())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn selective_download() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().canonicalize()?;
    let source = root.join("bundle");
    let dest = root.join("downloads");
    let seeder = local_session(&source, false).await?;
    let tracker = tracker(seeder.listen_addr().unwrap()).await?;
    for name in ["wanted", "skip"] {
        fs::write(source.join(name), vec![42; 65536])?;
    }
    let (torrent, handle) = seeder
        .create_and_serve_torrent(
            &source,
            CreateTorrentOptions {
                trackers: vec![tracker],
                piece_length: Some(16384),
                ..Default::default()
            },
        )
        .await?;
    timeout(Duration::from_secs(5), handle.wait_until_completed()).await??;
    let id = torrent.info_hash().as_string();
    let q = Queue::open(
        root.join("state"),
        dest.clone(),
        local_session(&dest, true).await?,
    )
    .await?;
    let mut settings = q.snapshot().await.settings;
    settings.notify = false;
    settings.down_limit = 1;
    assert!(q.settings(settings.clone()).await.is_err());
    settings.down_limit = 512;
    q.settings(settings.clone()).await?;
    let file = root.join("fixture.torrent");
    fs::write(&file, torrent.as_bytes()?)?;
    q.add(file.to_string_lossy().into()).await?;
    timeout(Duration::from_secs(5), async {
        while !q.snapshot().await.items[0].choosing {
            sleep(Duration::from_millis(20)).await;
        }
    })
    .await?;
    assert!(!dest.join("bundle").exists());
    let choices = q.choices(&id).await?;
    assert_eq!(choices.len(), 2);
    let wanted = choices.iter().find(|f| f.path.ends_with("wanted")).unwrap();
    assert!(q.choose(id.clone(), vec![]).await.is_err());
    assert!(q.choose(id.clone(), vec![999]).await.is_err());
    q.choose(id.clone(), vec![wanted.index]).await?;
    timeout(Duration::from_secs(20), async {
        loop {
            q.tick().await.unwrap();
            let row = &q.snapshot().await.items[0];
            assert!(row.error.is_none(), "{:?}", row.error);
            if row.done {
                break;
            }
            sleep(Duration::from_millis(50)).await;
        }
    })
    .await?;
    assert_eq!(fs::read(dest.join(&wanted.path))?, vec![42; 65536]);
    assert!(fs::read(dest.join("bundle/skip"))?.iter().all(|v| *v == 0));
    let mut e = q.state.lock().await.store.items[0].clone();
    settings.ratio_limit = 1.5;
    settings.seed_minutes = 1;
    e.sent = 149;
    assert!(!scheduler::limit_reached(&e, &settings, 100));
    e.sent = 150;
    assert!(scheduler::limit_reached(&e, &settings, 100));
    e.sent = 0;
    e.seed_ms = 60000;
    assert!(scheduler::limit_reached(&e, &settings, 100));
    q.session.stop().await;
    seeder.stop().await;
    Ok(())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn auto_selects_all_files_after_timeout_when_enabled() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().canonicalize()?;
    let source = root.join("bundle");
    let dest = root.join("downloads");
    let seeder = local_session(&source, false).await?;
    for name in ["first", "second"] {
        fs::write(source.join(name), vec![42; 65536])?;
    }
    let (torrent, _) = seeder
        .create_and_serve_torrent(&source, CreateTorrentOptions::default())
        .await?;
    let id = torrent.info_hash().as_string();
    let q = Queue::open(
        root.join("state"),
        dest.clone(),
        local_session(&dest, false).await?,
    )
    .await?;
    assert!(q.snapshot().await.settings.auto_select_all);
    let file = root.join("fixture.torrent");
    fs::write(&file, torrent.as_bytes()?)?;
    q.add(file.to_string_lossy().into()).await?;
    timeout(Duration::from_secs(5), async {
        while !q.snapshot().await.items[0].choosing {
            sleep(Duration::from_millis(20)).await;
        }
    })
    .await?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_secs();
    {
        let mut state = q.state.lock().await;
        state.store.items[0].waiting_since = Some(now.saturating_sub(44));
    }
    q.auto_select_waiting().await?;
    assert!(q.snapshot().await.items[0].choosing);
    let mut settings = q.snapshot().await.settings;
    settings.auto_select_all = false;
    q.settings(settings.clone()).await?;
    {
        let mut state = q.state.lock().await;
        state.store.items[0].waiting_since = Some(0);
    }
    q.auto_select_waiting().await?;
    assert!(q.snapshot().await.items[0].choosing);
    let indices = q
        .choices(&id)
        .await?
        .into_iter()
        .map(|file| file.index)
        .collect::<Vec<_>>();
    settings.auto_select_all = true;
    q.settings(settings).await?;
    q.auto_select_waiting().await?;
    let state = q.state.lock().await;
    let entry = &state.store.items[0];
    assert!(entry.waiting.is_empty());
    assert_eq!(entry.selected.as_ref(), Some(&indices));
    drop(state);
    q.session.stop().await;
    seeder.stop().await;
    Ok(())
}

#[tokio::test]
#[ignore = "manual timing sample with 60 paused entries"]
async fn benchmark_queue() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let folder = tmp.path().join("downloads");
    let data = tmp.path().join("state");
    let items: Vec<_> = (0..60).map(|i| serde_json::json!({
        "id":format!("{i:040x}"),"name":format!("Sample {i}"),"root":folder,
        "files":[],"kind":"Archive","seed":false,"paused":true,"completed":false,"removing":false
    })).collect();
    fs::create_dir_all(&data)?;
    fs::write(
        data.join("queue.json"),
        serde_json::to_vec(&serde_json::json!({
            "version":2,"items":items,
            "settings":{"folder":folder,"theme":"liquidglass","opacity":85,"seed":false,"notify":false}
        }))?,
    )?;
    let start = std::time::Instant::now();
    let q = Queue::open(data, folder.clone(), local_session(&folder, false).await?).await?;
    assert_eq!(q.snapshot().await.items.len(), 60);
    println!("Session to first snapshot {:?}", start.elapsed());
    for _ in 0..13 {
        q.tick().await?;
        sleep(Duration::from_millis(400)).await;
    }
    assert!(
        q.snapshot()
            .await
            .items
            .iter()
            .all(|r| r.paused && r.error.is_none())
    );
    q.session.stop().await;
    Ok(())
}
