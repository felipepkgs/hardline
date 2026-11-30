#[cfg(target_os = "windows")]
use std::process::Command;

#[cfg(any(target_os = "windows", test))]
fn valid_version(value: &str) -> bool {
    let parts = value.split('.').collect::<Vec<_>>();
    parts.len() == 4
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
        && parts
            .iter()
            .any(|part| part.parse::<u64>().is_ok_and(|n| n > 0))
}

#[cfg(target_os = "windows")]
pub fn is_available() -> bool {
    const RUNTIME: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    [
        format!("HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{RUNTIME}"),
        format!("HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{RUNTIME}"),
        format!("HKCU\\Software\\Microsoft\\EdgeUpdate\\Clients\\{RUNTIME}"),
    ]
    .iter()
    .any(|key| {
        Command::new("reg.exe")
            .args(["query", key, "/v", "pv"])
            .output()
            .ok()
            .filter(|result| result.status.success())
            .and_then(|result| String::from_utf8(result.stdout).ok())
            .is_some_and(|output| {
                output.lines().any(|line| {
                    let mut fields = line.split_whitespace();
                    fields.next() == Some("pv")
                        && fields.next() == Some("REG_SZ")
                        && fields.next().is_some_and(valid_version)
                })
            })
    })
}

#[cfg(not(target_os = "windows"))]
pub fn is_available() -> bool {
    true
}

#[cfg(target_os = "windows")]
pub fn show_install_notice() {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn MessageBoxW(
            window: *mut std::ffi::c_void,
            text: *const u16,
            caption: *const u16,
            kind: u32,
        ) -> i32;
    }

    let message = std::ffi::OsStr::new(
        "Hardline needs the Microsoft Edge WebView2 Runtime to display its interface.\n\nInstall the Evergreen Runtime, then reopen Hardline:\nhttps://developer.microsoft.com/microsoft-edge/webview2/",
    ).encode_wide().chain(Some(0)).collect::<Vec<_>>();
    let title = std::ffi::OsStr::new("Hardline — WebView2 required")
        .encode_wide()
        .chain(Some(0))
        .collect::<Vec<_>>();
    unsafe {
        MessageBoxW(std::ptr::null_mut(), message.as_ptr(), title.as_ptr(), 0x10);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn show_install_notice() {}

#[cfg(test)]
mod tests {
    use super::valid_version;

    #[test]
    fn validates_webview_runtime_versions() {
        assert!(valid_version("146.0.3912.60"));
        assert!(!valid_version("0.0.0.0"));
        assert!(!valid_version("146.0.bad.60"));
        assert!(!valid_version("146.0.3912"));
    }
}
