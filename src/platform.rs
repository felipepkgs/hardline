use anyhow::Result;
use std::path::Path;
#[cfg(not(target_os = "macos"))]
use std::path::PathBuf;

pub fn reveal(path: &Path) -> Result<()> {
    Ok(tauri_plugin_opener::reveal_item_in_dir(path)?)
}
pub fn trash(path: &Path) -> Result<()> {
    Ok(trash::delete(path)?)
}

#[cfg(target_os = "macos")]
mod native {
    use std::ffi::{CString, c_char};
    use std::path::PathBuf;
    unsafe extern "C" {
        fn hardline_setup_notifications();
        fn hardline_request_notifications();
        fn hardline_notify(name: *const c_char, path: *const c_char);
    }
    // UserNotifications requires a bundle. The development binary can still transfer files.
    fn bundled() -> bool {
        std::env::current_exe().ok().is_some_and(|p| {
            p.ancestors()
                .any(|a| a.extension().is_some_and(|e| e == "app"))
        })
    }
    pub fn setup() {
        if bundled() {
            unsafe { hardline_setup_notifications() };
        }
    }
    pub fn request() {
        if bundled() {
            unsafe { hardline_request_notifications() };
        }
    }
    pub fn notify(name: String, path: PathBuf) {
        if bundled()
            && let (Ok(name), Some(path)) = (CString::new(name), path.to_str())
            && let Ok(path) = CString::new(path)
        {
            unsafe { hardline_notify(name.as_ptr(), path.as_ptr()) };
        }
    }
}
#[cfg(target_os = "macos")]
pub use native::{notify, request, setup};
#[cfg(not(target_os = "macos"))]
pub fn notify(_: String, _: PathBuf) {}
#[cfg(not(target_os = "macos"))]
pub fn setup() {}
#[cfg(not(target_os = "macos"))]
pub fn request() {}
