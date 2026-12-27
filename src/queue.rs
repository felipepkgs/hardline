#[path = "scheduler.rs"]
mod scheduler;
use crate::{
    files::{self, OwnedFile},
    platform,
};
use anyhow::{Context, Result, ensure};
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, Magnet, ManagedTorrent, ManagedTorrentState,
    Session, TorrentStatsState,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Arc,
};
use tokio::sync::Mutex;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Directive,
    Finch,
    Construct,
    LiquidGlass,
}

pub const DEFAULT_PEER_LIMIT: usize = 64;

#[derive(Clone, Serialize, Deserialize)]
pub struct Settings {
    pub folder: PathBuf,
    pub theme: Theme,
    #[serde(default = "default_opacity")]
    pub opacity: u8,
    pub seed: bool,
    pub notify: bool,
    #[serde(default = "default_auto_select_all")]
    pub auto_select_all: bool,
    #[serde(default = "default_peer_limit")]
    pub peer_limit: usize,
    #[serde(default = "default_downloads")]
    pub downloads: usize,
    #[serde(default)]
    pub down_limit: u32,
    #[serde(default)]
    pub up_limit: u32,
    #[serde(default)]
    pub ratio_limit: f64,
    #[serde(default)]
    pub seed_minutes: u32,
    #[serde(skip_deserializing)]
    pub slow: bool,
}

fn default_downloads() -> usize {
    3
}

fn default_auto_select_all() -> bool {
    true
}

fn default_peer_limit() -> usize {
    DEFAULT_PEER_LIMIT
}

fn default_opacity() -> u8 {
    85
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AddOutcome {
    Added,
    Duplicate,
}

#[derive(Clone, Serialize, Debug)]
pub struct Issue {
    summary: String,
    details: String,
    recheck: bool,
}

pub fn explain_error(error: &anyhow::Error) -> Issue {
    use std::io::ErrorKind;
    if error.is::<files::ExfatMismatch>() {
        return Issue {
            summary:
                "Could not match the original exFAT file by creation time. Review the destination before resuming."
                    .into(),
            details: error.to_string(),
            recheck: true,
        };
    }
    let io = error.downcast_ref::<std::io::Error>();
    let summary = match io.map(|e| (e.kind(), e.raw_os_error())) {
        #[cfg(unix)]
        Some((_, Some(23 | 24))) => {
            "Open-file limit reached. Reduce active torrents or lower the peer limit, then retry."
        }
        #[cfg(windows)]
        Some((_, Some(4))) => {
            "Open-file limit reached. Reduce active torrents or lower the peer limit, then retry."
        }
        Some((ErrorKind::NotFound, _)) => {
            "Folder or file missing. Reconnect the drive or restore the file, then retry."
        }
        Some((ErrorKind::PermissionDenied, _)) => {
            "Access denied. Check folder permissions, then retry."
        }
        Some((ErrorKind::StorageFull, _)) => "Disk full. Free up space, then retry.",
        Some((ErrorKind::AlreadyExists, _)) => {
            "File already exists. Move the conflicting file, then retry."
        }
        Some((ErrorKind::ReadOnlyFilesystem, _)) => {
            "Drive is read-only. Restore write access, then retry."
        }
        _ => {
            return Issue {
                summary: error.to_string(),
                details: format!("{error:#}"),
                recheck: false,
            };
        }
    };
    Issue {
        summary: summary.into(),
        details: format!("{error:#}"),
        recheck: false,
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Choice {
    index: usize,
    path: PathBuf,
    bytes: u64,
}

#[derive(Clone, Serialize, Deserialize)]
struct Entry {
    #[serde(default)]
    added: u64,
    #[serde(default)]
    waiting: Vec<Choice>,
    #[serde(default)]
    waiting_since: Option<u64>,
    #[serde(default)]
    selected: Option<Vec<usize>>,
    #[serde(default)]
    seed_ms: u64,
    #[serde(default)]
    sent: u64,
    id: String,
    magnet: Option<String>,
    name: String,
    root: PathBuf,
    output: Option<PathBuf>,
    files: Vec<OwnedFile>,
    kind: String,
    seed: bool,
    paused: bool,
    completed: bool,
    removing: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct Store {
    #[serde(default)]
    suspended: bool,
    version: u8,
    settings: Settings,
    items: Vec<Entry>,
}

struct State {
    store: Store,
    handles: HashMap<String, Arc<ManagedTorrent>>,
    tasks: HashMap<String, tokio::task::JoinHandle<()>>,
    errors: HashMap<String, Issue>,
    progress: Option<u64>,
    meters: HashMap<String, scheduler::Meter>,
}

pub struct Queue {
    pub session: Arc<Session>,
    data: PathBuf,
    // Serialize writes while allowing UI snapshots during engine and filesystem work.
    writer: Mutex<()>,
    state: Mutex<State>,
}

fn atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().context("Missing parent directory")?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).with_context(|| {
        format!(
            "Cannot create a temporary file in '{}' to save Hardline's queue.",
            parent.display()
        )
    })?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

#[derive(Serialize)]
pub struct Row {
    added: u64,
    root: PathBuf,
    peers: u32,
    seeders: u32,
    uploaded: u64,
    choosing: bool,
    id: String,
    name: String,
    kind: String,
    status: String,
    seed: bool,
    paused: bool,
    done: bool,
    bytes: u64,
    total: u64,
    down: f64,
    up: f64,
    error: Option<Issue>,
}

#[derive(Serialize)]
pub struct Snapshot {
    suspended: bool,
    pub settings: Settings,
    items: Vec<Row>,
    mac: bool,
    version: &'static str,
}

impl Queue {
    pub async fn open(data: PathBuf, folder: PathBuf, session: Arc<Session>) -> Result<Arc<Self>> {
        fs::create_dir_all(&data)?;
        let mut store: Store = match fs::read(data.join("queue.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes).context("Cannot read the saved queue")?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Store {
                version: 2,
                suspended: false,
                settings: Settings {
                    folder,
                    theme: Theme::LiquidGlass,
                    opacity: default_opacity(),
                    seed: false,
                    notify: true,
                    auto_select_all: default_auto_select_all(),
                    peer_limit: DEFAULT_PEER_LIMIT,
                    downloads: default_downloads(),
                    down_limit: 0,
                    up_limit: 0,
                    ratio_limit: 0.,
                    seed_minutes: 0,
                    slow: false,
                },
                items: vec![],
            },
            Err(e) => return Err(e.into()),
        };
        if store.version == 1 {
            store.version = 2;
            store.settings.theme = Theme::LiquidGlass;
            store.settings.peer_limit = DEFAULT_PEER_LIMIT;
            atomic(&data.join("queue.json"), &serde_json::to_vec(&store)?)?;
        }
        if store
            .items
            .iter()
            .any(|e| !e.waiting.is_empty() && e.waiting_since.is_none())
        {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_secs();
            for entry in &mut store.items {
                if !entry.waiting.is_empty() && entry.waiting_since.is_none() {
                    entry.waiting_since = Some(now);
                }
            }
            atomic(&data.join("queue.json"), &serde_json::to_vec(&store)?)?;
        }
        ensure!(
            (1..=8).contains(&store.settings.downloads),
            "Invalid download limit"
        );
        ensure!(store.version == 2, "Unsupported queue version");
        scheduler::apply(&session, &store.settings)?;
        let ids = store
            .items
            .iter()
            .filter(|e| !e.removing && e.waiting.is_empty())
            .map(|e| e.id.clone())
            .collect::<Vec<_>>();
        let q = Arc::new(Self {
            session,
            data,
            writer: Mutex::new(()),
            state: Mutex::new(State {
                store,
                handles: HashMap::new(),
                tasks: HashMap::new(),
                errors: HashMap::new(),
                progress: None,
                meters: HashMap::new(),
            }),
        });
        for id in ids {
            q.start(id, false).await;
        }
        Ok(q)
    }

    fn save(&self, store: &Store) -> Result<()> {
        atomic(&self.data.join("queue.json"), &serde_json::to_vec(store)?)
    }
    fn metadata(&self, id: &str) -> PathBuf {
        self.data.join(format!("{id}.torrent"))
    }

    pub async fn settings(&self, mut settings: Settings) -> Result<()> {
        ensure!(
            (1..=8).contains(&settings.downloads),
            "Choose 1 to 8 active downloads"
        );
        ensure!(
            (60..=100).contains(&settings.opacity),
            "Choose opacity between 60% and 100%"
        );
        ensure!(
            matches!(settings.peer_limit, 64 | 128),
            "Choose a peer limit of 64 or 128"
        );
        let _writer = self.writer.lock().await;
        let mut next = self.state.lock().await.store.clone();
        if settings.folder != next.settings.folder {
            ensure!(
                settings.folder.is_absolute() && settings.folder.is_dir(),
                "Choose an existing folder"
            );
            settings.folder = settings.folder.canonicalize().with_context(|| format!(
                "Cannot access download folder '{}'. Check that the drive is connected and writable.",
                settings.folder.display()
            ))?;
        }
        let request = !next.settings.notify && settings.notify;
        settings.slow = next.settings.slow;
        scheduler::validate(&settings)?;
        next.settings = settings;
        self.save(&next)?;
        self.state.lock().await.store = next;
        scheduler::apply(&self.session, &self.state.lock().await.store.settings)?;
        if request {
            platform::request();
        }
        Ok(())
    }

    pub async fn add(self: &Arc<Self>, source: String) -> Result<AddOutcome> {
        let (id, name, bytes, magnet) = if source.starts_with("magnet:?") {
            let m = Magnet::parse(&source).context("This magnet link is invalid.")?;
            let id = m
                .as_id20()
                .context("This magnet uses a v2-only info hash. Hardline currently requires a v1 info hash.")?
                .as_string();
            (
                id,
                m.name.unwrap_or_else(|| "Resolving magnet".into()),
                None,
                Some(source),
            )
        } else {
            let path = Path::new(&source);
            ensure!(
                path.is_absolute()
                    && path
                        .extension()
                        .is_some_and(|e| e.eq_ignore_ascii_case("torrent")),
                "Choose a .torrent file or paste a magnet link"
            );
            let meta = fs::metadata(path)
                .with_context(|| format!("Cannot access torrent file '{}'.", path.display()))?;
            ensure!(
                meta.is_file() && meta.len() <= 64 * 1024 * 1024,
                "Invalid or oversized .torrent file"
            );
            let bytes = fs::read(path)
                .with_context(|| format!("Cannot read torrent file '{}'.", path.display()))?;
            let torrent = librqbit::torrent_from_bytes(&bytes)
                .context("This .torrent file is invalid or damaged.")?;
            (
                torrent.info_hash.as_string(),
                path.file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned(),
                Some(bytes),
                None,
            )
        };
        let _writer = self.writer.lock().await;
        let mut next = self.state.lock().await.store.clone();
        if next.items.iter().any(|e| e.id == id) {
            return Ok(AddOutcome::Duplicate);
        }
        fs::create_dir_all(&next.settings.folder).with_context(|| {
            format!(
                "Cannot access download folder '{}'. Check that the drive is connected and writable.",
                next.settings.folder.display()
            )
        })?;
        let root = next.settings.folder.canonicalize().with_context(|| {
            format!(
                "Download folder is unavailable at '{}'. Reconnect its drive to continue.",
                next.settings.folder.display()
            )
        })?;
        if let Some(bytes) = bytes {
            atomic(&self.metadata(&id), &bytes)?;
        }
        next.items.push(Entry {
            added: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_secs(),
            waiting: vec![],
            waiting_since: None,
            selected: None,
            seed_ms: 0,
            sent: 0,
            id: id.clone(),
            name,
            root,
            output: None,
            files: vec![],
            magnet,
            seed: next.settings.seed,
            paused: false,
            completed: false,
            removing: false,
            kind: "Unknown".into(),
        });
        self.save(&next)?;
        let notify = next.settings.notify;
        self.state.lock().await.store = next;
        if notify {
            platform::request();
        }
        self.start(id, false).await;
        Ok(AddOutcome::Added)
    }

    async fn start(self: &Arc<Self>, id: String, confirmed: bool) {
        let mut s = self.state.lock().await;
        if s.tasks.contains_key(&id) || s.handles.contains_key(&id) {
            return;
        }
        let q = self.clone();
        let key = id.clone();
        let task = tokio::spawn(async move {
            let result = q.attach(&key, confirmed).await;
            let mut s = q.state.lock().await;
            if let Err(e) = result {
                s.errors.insert(key.clone(), explain_error(&e));
            } else {
                s.errors.remove(&key);
            }
            s.tasks.remove(&key);
        });
        s.tasks.insert(id, task);
    }

    async fn attach(&self, id: &str, confirmed: bool) -> Result<()> {
        let (entry, peer_limit) = {
            let s = self.state.lock().await;
            (
                s.store
                    .items
                    .iter()
                    .find(|e| e.id == id)
                    .cloned()
                    .context("Removed")?,
                s.store.settings.peer_limit,
            )
        };
        if entry.removing || !entry.waiting.is_empty() {
            return Ok(());
        }
        let cached = self.metadata(id);
        let is_magnet = entry.magnet.is_some();
        let source = if cached.try_exists()? {
            AddTorrent::from_bytes(fs::read(&cached).with_context(|| {
                format!(
                    "Cannot read cached torrent metadata at '{}'.",
                    cached.display()
                )
            })?)
        } else {
            if entry.paused || self.state.lock().await.store.suspended {
                return Ok(());
            }
            AddTorrent::from_url(entry.magnet.context("Missing torrent source")?)
        };
        let resolution_context = if is_magnet {
            "Could not resolve metadata from this magnet. Check your connection and whether peers or trackers are available."
        } else {
            "Could not read the cached torrent metadata."
        };
        let AddTorrentResponse::ListOnly(list) = self
            .session
            .add_torrent(
                source,
                Some(AddTorrentOptions {
                    list_only: true,
                    ..Default::default()
                }),
            )
            .await
            .context(resolution_context)?
        else {
            anyhow::bail!("Unexpected metadata response")
        };
        ensure!(
            list.info_hash.as_string() == id,
            "Metadata identity changed"
        );
        let name = list
            .info
            .name()
            .map(|n| n.into_owned())
            .unwrap_or_else(|| id.to_owned());
        let mut base = PathBuf::new();
        if list.info.info().files.is_some() {
            base.push(files::resolve_component(&name)?);
        }
        let mut paths = vec![];
        let mut lengths = vec![];
        let mut indices = vec![];
        for (index, f) in list.info.iter_file_details().enumerate() {
            if f.attrs().padding {
                continue;
            }
            ensure!(
                !f.attrs().symlink && f.symlink_path.is_none(),
                "Symlink payloads are unsupported"
            );
            let mut path = base.clone();
            for part in f.filename.iter_components() {
                path.push(files::resolve_component(&part)?);
            }
            files::safe_relative(&path)?;
            indices.push(index);
            paths.push(path);
            lengths.push(f.len);
        }
        ensure!(!paths.is_empty(), "Torrent has no downloadable files");
        let _writer = self.writer.lock().await;
        let mut next = self.state.lock().await.store.clone();
        let index = next
            .items
            .iter()
            .position(|e| e.id == id)
            .context("Removed")?;
        // Check every attachment, including automatic remounts, under the writer lock.
        let owned: std::collections::HashSet<_> = next.items[index]
            .files
            .iter()
            .map(|file| next.items[index].root.join(&file.path))
            .collect();
        if !owned.is_empty() {
            ensure!(
                !next.items.iter().any(|other| other.id != id
                    && other
                        .files
                        .iter()
                        .any(|file| owned.contains(&other.root.join(&file.path)))),
                "A file belongs to another transfer"
            );
        }
        let e = &mut next.items[index];
        e.name = name;
        e.kind = files::kind(&paths).into();
        e.output = Some(if base.as_os_str().is_empty() {
            paths[0].clone()
        } else {
            base.clone()
        });
        if paths.len() > 1 && e.files.is_empty() && e.selected.is_none() {
            atomic(&cached, &list.torrent_bytes)?;
            e.waiting = indices
                .into_iter()
                .zip(paths)
                .zip(lengths)
                .map(|((index, path), bytes)| Choice { index, path, bytes })
                .collect();
            e.waiting_since = Some(
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)?
                    .as_secs(),
            );
            self.save(&next)?;
            self.state.lock().await.store = next;
            return Ok(());
        }
        let preparation = (|| -> Result<()> {
            let mut verified = e.files.clone();
            let mut required = 0u64;
            for ((path, length), index) in paths.iter().zip(lengths).zip(indices) {
                let existing = if let Some(file) = verified.iter_mut().find(|f| &f.path == path) {
                    file.verify_resume(&e.root, length, confirmed)?
                } else {
                    0
                };
                if e.selected
                    .as_ref()
                    .is_some_and(|ids| ids.binary_search(&index).is_err())
                {
                    continue;
                }
                required = required
                    .checked_add(length.saturating_sub(existing))
                    .context("Invalid torrent size")?;
            }
            if required > 0 {
                let free = fs2::available_space(&e.root).with_context(|| {
                    format!("Cannot check free space in '{}'", e.root.display())
                })?;
                ensure!(
                    required <= free,
                    "Not enough space. Free at least {} MiB on '{}' and retry.",
                    (required - free).div_ceil(1048576),
                    e.root.display()
                );
            }
            e.files = verified;
            for path in paths {
                if !e.files.iter().any(|f| f.path == path) {
                    e.files.push(OwnedFile::reserve(&e.root, path)?);
                }
            }
            Ok(())
        })();
        self.save(&next)?;
        self.state.lock().await.store = next;
        preparation?;
        if !cached.exists() {
            atomic(&cached, &list.torrent_bytes)?;
        }
        let dest = entry.root.join(base);
        let opts = AddTorrentOptions {
            paused: true,
            overwrite: true,
            only_files: entry.selected.clone(),
            peer_limit: Some(peer_limit),
            output_folder: Some(
                dest.to_str()
                    .context("Invalid destination encoding")?
                    .into(),
            ),
            initial_peers: Some(list.seen_peers),
            ..Default::default()
        };
        let handle = self
            .session
            .add_torrent(AddTorrent::from_bytes(list.torrent_bytes), Some(opts))
            .await
            .with_context(|| {
                format!(
                    "Could not start download in '{}'. Check that the drive is connected and writable.",
                    dest.display()
                )
            })?
            .into_handle()
            .context("Missing transfer handle")?;
        let mut state = self.state.lock().await;
        state.meters.remove(id);
        state.handles.insert(id.to_owned(), handle);
        Ok(())
    }

    pub async fn recover_drives(self: &Arc<Self>, missing: &mut std::collections::HashSet<String>) {
        let candidates = {
            let s = self.state.lock().await;
            s.store
                .items
                .iter()
                .filter(|e| !e.paused && !e.removing && !e.files.is_empty())
                .map(|e| (e.id.clone(), e.root.clone()))
                .collect::<Vec<_>>()
        };
        missing.retain(|id| candidates.iter().any(|(key, _)| key == id));
        let mut availability = HashMap::new();
        for (id, root) in candidates {
            match availability
                .entry(root.clone())
                .or_insert_with(|| root.try_exists().ok())
            {
                Some(false) => {
                    missing.insert(id);
                }
                Some(true) if missing.remove(&id) => {
                    if let Err(err) = self.action(id, "recover").await {
                        eprintln!("Drive recovery failed: {err}");
                    }
                }
                _ => {}
            }
        }
    }

    #[cfg(target_os = "macos")]
    pub async fn progress(&self) -> Option<u64> {
        self.state.lock().await.progress
    }
    pub async fn snapshot(&self) -> Snapshot {
        let s = self.state.lock().await;
        let items = s
            .store
            .items
            .iter()
            .map(|e| {
                let stats = s.handles.get(&e.id).map(|h| h.stats());
                let error = s.errors.get(&e.id).cloned().or_else(|| {
                    stats.as_ref()?.error.as_ref()?;
                    s.handles.get(&e.id)?.with_state(|state| match state {
                        ManagedTorrentState::Error(err) => Some(explain_error(err)),
                        _ => None,
                    })
                });
                let done = stats.as_ref().is_some_and(|v| {
                    v.finished
                        && matches!(v.state, TorrentStatsState::Paused | TorrentStatsState::Live)
                });
                let status = if e.removing {
                    "Removal pending"
                } else if error.is_some() {
                    "Transfer failed"
                } else if !e.waiting.is_empty() {
                    "Choose files"
                } else if s.store.suspended && !e.paused && (!done || e.seed) {
                    "Suspended"
                } else if done {
                    "✓ Complete"
                } else if e.paused {
                    "Paused"
                } else if stats
                    .as_ref()
                    .is_some_and(|v| matches!(v.state, TorrentStatsState::Initializing { .. }))
                {
                    "Checking files"
                } else if stats
                    .as_ref()
                    .is_some_and(|v| matches!(v.state, TorrentStatsState::Paused))
                {
                    "Queued"
                } else if stats.is_none() {
                    "Finding metadata"
                } else {
                    "Downloading"
                };
                let live = stats.as_ref().and_then(|v| v.live.as_ref());
                Row {
                    added: e.added,
                    root: e.root.join(e.output.as_deref().unwrap_or(Path::new(""))),
                    peers: live.map_or(0, |v| v.snapshot.peer_stats.live),
                    seeders: live.map_or(0, |v| v.snapshot.peer_stats.live_seeders),
                    uploaded: e.sent,
                    choosing: !e.waiting.is_empty(),
                    id: e.id.clone(),
                    name: e.name.clone(),
                    kind: e.kind.clone(),
                    status: status.into(),
                    seed: e.seed,
                    paused: e.paused,
                    done,
                    bytes: stats.as_ref().map_or(0, |v| v.progress_bytes),
                    total: stats.as_ref().map_or(0, |v| v.total_bytes),
                    down: live.map_or(0., |v| v.download_speed.mbps),
                    up: live.map_or(0., |v| v.upload_speed.mbps),
                    error,
                }
            })
            .collect();
        Snapshot {
            suspended: s.store.suspended,
            settings: s.store.settings.clone(),
            items,
            version: env!("CARGO_PKG_VERSION"),
            mac: cfg!(target_os = "macos"),
        }
    }

    pub async fn choices(&self, id: &str) -> Result<Vec<Choice>> {
        let s = self.state.lock().await;
        Ok(s.store
            .items
            .iter()
            .find(|e| e.id == id && !e.removing)
            .context("Transfer unavailable")?
            .waiting
            .clone())
    }
    pub async fn auto_select_waiting(self: &Arc<Self>) -> Result<()> {
        const WAIT_SECS: u64 = 45;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_secs();
        let due = {
            let state = self.state.lock().await;
            if !state.store.settings.auto_select_all {
                return Ok(());
            }
            state
                .store
                .items
                .iter()
                .filter(|entry| {
                    !entry.waiting.is_empty()
                        && entry
                            .waiting_since
                            .is_some_and(|since| now.saturating_sub(since) >= WAIT_SECS)
                })
                .map(|entry| {
                    (
                        entry.id.clone(),
                        entry.waiting.iter().map(|file| file.index).collect(),
                    )
                })
                .collect::<Vec<_>>()
        };
        for (id, selection) in due {
            if let Err(error) = self.clone().choose(id.clone(), selection).await {
                let mut state = self.state.lock().await;
                if state
                    .store
                    .items
                    .iter()
                    .any(|entry| entry.id == id && !entry.waiting.is_empty())
                {
                    if let Some(entry) = state.store.items.iter_mut().find(|entry| entry.id == id) {
                        entry.waiting_since = None;
                    }
                    state.errors.insert(id, explain_error(&error));
                }
            }
        }
        Ok(())
    }
    pub async fn choose(self: &Arc<Self>, id: String, mut selection: Vec<usize>) -> Result<()> {
        let _writer = self.writer.lock().await;
        let mut next = self.state.lock().await.store.clone();
        let entry = next
            .items
            .iter_mut()
            .find(|e| e.id == id && !e.removing)
            .context("Transfer unavailable")?;
        if entry.waiting.is_empty() && entry.selected.is_some() {
            return Ok(());
        }
        selection.sort_unstable();
        selection.dedup();
        ensure!(
            !selection.is_empty()
                && selection
                    .iter()
                    .all(|i| entry.waiting.binary_search_by_key(i, |f| f.index).is_ok()),
            "Select at least one valid file"
        );
        entry.selected = Some(selection);
        entry.waiting.clear();
        entry.waiting_since = None;
        entry.paused = false;
        self.save(&next)?;
        self.state.lock().await.store = next;
        self.start(id, false).await;
        Ok(())
    }
    pub async fn action(self: &Arc<Self>, id: String, action: &str) -> Result<()> {
        let writer = self.writer.lock().await;
        let mut next = self.state.lock().await.store.clone();
        let i = next
            .items
            .iter()
            .position(|e| e.id == id)
            .context("Torrent is no longer in the queue")?;
        let e = &mut next.items[i];
        match action {
            "up" | "down" | "now" => {
                ensure!(!e.removing, "Removal pending");
                if action == "now" {
                    ensure!(
                        e.waiting.is_empty() && !next.suspended,
                        "Choose files and resume the queue first"
                    );
                }
                let target = match action {
                    "up" => i.saturating_sub(1),
                    "down" => (i + 1).min(next.items.len() - 1),
                    _ => {
                        next.items[i].paused = false;
                        0
                    }
                };
                let item = next.items.remove(i);
                next.items.insert(target, item);
                self.save(&next)?;
                self.state.lock().await.store = next;
                drop(writer);
                if action == "now" {
                    self.start(id, false).await;
                }
                return self.tick().await;
            }
            "reveal" => {
                return platform::reveal(
                    &e.root
                        .join(e.output.as_ref().context("Still finding metadata")?),
                );
            }
            "forget" | "trash" => {
                e.removing = true;
                self.save(&next)?;
                let mut s = self.state.lock().await;
                s.store = next.clone();
                if let Some(task) = s.tasks.remove(&id) {
                    task.abort();
                }
                s.meters.remove(&id);
                let handle = s.handles.remove(&id);
                drop(s);
                if let Some(h) = handle {
                    self.session.delete(h.id().into(), false).await?;
                }
                if action == "trash" {
                    let entry = &next.items[i];
                    ensure!(
                        entry.root.is_dir(),
                        "Reconnect the download drive before deleting files."
                    );
                    for file in &entry.files {
                        if !entry.root.join(&file.path).try_exists()? {
                            continue;
                        }
                        let path = file.verify(&entry.root)?;
                        ensure!(
                            !next.items.iter().any(|other| other.id != id
                                && other.files.iter().any(|f| other.root.join(&f.path) == path)),
                            "File belongs to another torrent"
                        );
                        platform::trash(&path)?;
                    }
                }
                next.items.remove(i);
                self.save(&next)?;
                let mut s = self.state.lock().await;
                s.store = next;
                s.errors.remove(&id);
                drop(s);
                if self.metadata(&id).exists() {
                    fs::remove_file(self.metadata(&id))?;
                }
                return Ok(());
            }
            _ if e.removing => anyhow::bail!("Finish removal or remove the torrent from the list"),
            "recheck" => {
                let mut s = self.state.lock().await;
                ensure!(
                    s.errors.get(&id).is_some_and(|issue| issue.recheck)
                        && !s.handles.contains_key(&id)
                        && !s.tasks.contains_key(&id),
                    "Recheck is no longer available. Retry the transfer."
                );
                next.items[i].paused = false;
                self.save(&next)?;
                s.store = next;
                s.errors.remove(&id);
                drop(s);
                self.start(id, true).await;
                return Ok(());
            }
            "recover" => {
                if e.paused || e.files.is_empty() {
                    return Ok(());
                }
                let mut s = self.state.lock().await;
                s.errors.remove(&id);
                if let Some(task) = s.tasks.remove(&id) {
                    task.abort();
                }
                s.meters.remove(&id);
                let handle = s.handles.remove(&id);
                drop(s);
                if let Some(handle) = handle {
                    self.session.delete(handle.id().into(), false).await?;
                }
                self.start(id, false).await;
                return Ok(());
            }
            "seed" => {
                e.seed = true;
                e.seed_ms = 0;
            }
            "unseed" => e.seed = false,
            "pause" => e.paused = true,
            "resume" => e.paused = false,
            _ => anyhow::bail!("Unknown torrent action"),
        }
        self.save(&next)?;
        let mut s = self.state.lock().await;
        s.store = next;
        if action == "pause"
            && let Some(task) = s.tasks.remove(&id)
        {
            task.abort();
        }
        // A failed handle cannot be ticked. Reattach through the normal ownership checks.
        if action == "resume"
            && let Some(handle) = s.handles.get(&id)
            && matches!(handle.stats().state, TorrentStatsState::Error)
        {
            let handle_id = handle.id();
            s.handles.remove(&id);
            drop(s);
            self.session.delete(handle_id.into(), false).await?;
            s = self.state.lock().await;
        }
        let retry = action == "resume" && !s.handles.contains_key(&id);
        if retry {
            s.errors.remove(&id);
        }
        drop(s);
        if retry {
            self.start(id, false).await;
        }
        drop(writer);
        self.tick().await
    }
}

#[cfg(test)]
#[path = "queue_tests.rs"]
mod tests;
