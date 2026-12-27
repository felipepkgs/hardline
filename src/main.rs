#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod files;
mod platform;
mod queue;
mod webview2;

#[cfg(target_os = "macos")]
use queue::Theme;
use queue::{AddOutcome, DEFAULT_PEER_LIMIT, Issue, Queue, Settings, Snapshot, explain_error};
use std::{fs, io::Write, sync::Arc, time::Duration};
use tauri::{Manager, State};

type AppQueue<'a> = State<'a, Arc<Queue>>;

#[tauri::command]
async fn snapshot(q: AppQueue<'_>) -> Result<Snapshot, String> {
    Ok(q.snapshot().await)
}

#[tauri::command]
async fn add(q: AppQueue<'_>, source: String) -> Result<AddOutcome, Issue> {
    q.inner().add(source).await.map_err(|e| explain_error(&e))
}

#[tauri::command]
async fn drop_file(q: AppQueue<'_>, request: tauri::ipc::Request<'_>) -> Result<AddOutcome, Issue> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(explain_error(&anyhow::anyhow!("Expected torrent metadata")));
    };
    if bytes.len() > 64 * 1024 * 1024 {
        return Err(explain_error(&anyhow::anyhow!(
            "Torrent metadata is too large"
        )));
    }
    let mut temp = tempfile::Builder::new()
        .suffix(".torrent")
        .tempfile()
        .map_err(|e| explain_error(&e.into()))?;
    temp.write_all(bytes)
        .map_err(|e| explain_error(&e.into()))?;
    q.inner()
        .add(temp.path().to_string_lossy().into_owned())
        .await
        .map_err(|e| explain_error(&e))
}

#[tauri::command]
async fn action(q: AppQueue<'_>, id: String, action: String) -> Result<(), Issue> {
    q.inner()
        .action(id, &action)
        .await
        .map_err(|e| explain_error(&e))
}
#[tauri::command]
async fn save_settings(
    app: tauri::AppHandle,
    q: AppQueue<'_>,
    settings: Settings,
) -> Result<(), Issue> {
    let theme = settings.theme;
    q.settings(settings).await.map_err(|e| explain_error(&e))?;
    #[cfg(target_os = "macos")]
    if let Some(window) = app.get_webview_window("main") {
        apply_window_theme(&window, theme).map_err(|e| explain_error(&e.into()))?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, theme);
    Ok(())
}

#[cfg(target_os = "macos")]
fn apply_window_theme(window: &tauri::WebviewWindow, theme: Theme) -> tauri::Result<()> {
    use tauri::{
        utils::config::WindowEffectsConfig,
        window::{Effect, EffectState},
    };
    window.set_effects((theme == Theme::LiquidGlass).then(|| WindowEffectsConfig {
        effects: vec![Effect::LiquidGlassRegular, Effect::HudWindow],
        state: Some(EffectState::Active),
        radius: Some(18.0),
        color: None,
        interactive: false,
    }))
}
#[tauri::command]
fn attribution() -> Result<(), String> {
    tauri_plugin_opener::open_url("https://icons8.com", None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn control(q: AppQueue<'_>, action: String) -> Result<(), Issue> {
    q.control(&action).await.map_err(|e| explain_error(&e))
}
#[tauri::command]
async fn choices(q: AppQueue<'_>, id: String) -> Result<Vec<queue::Choice>, Issue> {
    q.choices(&id).await.map_err(|e| explain_error(&e))
}
#[tauri::command]
async fn choose(q: AppQueue<'_>, id: String, selection: Vec<usize>) -> Result<(), Issue> {
    q.inner()
        .choose(id, selection)
        .await
        .map_err(|e| explain_error(&e))
}

type Inbox = std::sync::Mutex<Vec<String>>;
#[tauri::command]
fn imports(inbox: State<'_, Inbox>) -> Vec<String> {
    std::mem::take(&mut *inbox.lock().unwrap())
}
fn receive(app: &tauri::AppHandle, sources: impl Iterator<Item = String>) {
    let inbox = app.state::<Inbox>();
    inbox.lock().unwrap().extend(sources.filter(|s| {
        s.starts_with("magnet:?")
            || (std::path::Path::new(s).is_absolute()
                && s.to_ascii_lowercase().ends_with(".torrent"))
    }));
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
        let _ = tauri::Emitter::emit(&w, "open-sources", ());
    }
}
fn main() {
    if !webview2::is_available() {
        webview2::show_install_notice();
        return;
    }

    let builder = tauri::Builder::default().manage(Inbox::default());
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _| {
        receive(app, args.into_iter().skip(1))
    }));
    builder.plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![snapshot,add,drop_file,action,save_settings,attribution,control,choices,choose,imports])
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            fs::create_dir_all(&data)?;
            let lock = fs::File::create(data.join("session.lock"))?;
            lock.try_lock().map_err(|_| "Another Hardline session is already open")?;
            app.manage(lock);
            let folder = app.path().download_dir()?.join("Torrents");
            let queue = tauri::async_runtime::block_on(async {
                let opts = librqbit::SessionOptions {
                    listen: Some(Default::default()),
                    peer_limit: Some(DEFAULT_PEER_LIMIT),
                    dht: Some(librqbit::DhtSessionConfig { persistence: None, ..Default::default() }),
                    ..Default::default()
                };
                let session = librqbit::Session::new_with_opts(folder.clone(), opts).await?;
                Queue::open(data, folder, session).await
            })?;
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window("main") {
                let theme = tauri::async_runtime::block_on(queue.snapshot()).settings.theme;
                apply_window_theme(&window, theme)?;
            }
            app.manage(queue.clone());
            #[cfg(windows)]
            receive(app.handle(),std::env::args().skip(1));
            #[cfg(target_os="macos")]
            let window = app.get_webview_window("main").ok_or("Missing main window")?;
            tauri::async_runtime::spawn(async move {
                #[cfg(target_os="macos")]
                let mut last = None;
                let mut missing = std::collections::HashSet::new();
                let mut drives = tokio::time::interval(Duration::from_secs(5));
                loop {
                    tokio::select! {
                        _ = drives.tick() => queue.recover_drives(&mut missing).await,
                        _ = queue.session.cancellation_token().cancelled() => break,
                        _ = tokio::time::sleep(Duration::from_millis(400)) => {
                            if let Err(e) = queue.auto_select_waiting().await {
                                eprintln!("Automatic file selection failed: {e}");
                            }
                            if let Err(e) = queue.tick().await { eprintln!("Queue update failed: {e}"); }
                            #[cfg(target_os="macos")]
                            {
                                use tauri::window::{ProgressBarState,ProgressBarStatus};
                                let progress = queue.progress().await;
                                if last != progress {
                                    let status = if progress.is_some() {
                                        ProgressBarStatus::Normal
                                    } else {
                                        ProgressBarStatus::None
                                    };
                                    if window.set_progress_bar(ProgressBarState { status: Some(status), progress }).is_ok() {
                                        last = progress;
                                    }
                                }
                            }
                        }
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|_window, _event| {
            #[cfg(target_os="macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = _event {
                api.prevent_close();
                let _ = _window.hide();
            }
        })
        .build(tauri::generate_context!()).expect("Cannot start Hardline")
        .run(|app,event| match event {
            #[cfg(target_os="macos")]
            tauri::RunEvent::Opened { urls } => receive(app, urls.into_iter().filter_map(|url| match url.scheme() {
                "magnet" => Some(url.to_string()),
                "file" => url.to_file_path().ok()?.into_os_string().into_string().ok(),
                _ => None
            })),
            #[cfg(target_os="macos")]
            tauri::RunEvent::Reopen { .. } => if let Some(w) = app.get_webview_window("main") {
                let _ = w.show(); let _ = w.set_focus();
            },
            tauri::RunEvent::Exit => {
                if let Some(q) = app.try_state::<Arc<Queue>>() {
                    tauri::async_runtime::block_on(async {
                        if let Err(err) = q.checkpoint().await {
                            eprintln!("Could not save transfer counters: {err}");
                        }
                        q.session.stop().await;
                    });
                }
            }
            _ => {}
        });
}
