use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Component, Path, PathBuf},
};

#[derive(Clone, Serialize, Deserialize)]
pub struct OwnedFile {
    pub path: PathBuf,
    identity: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    resume_identity: Option<String>,
}

fn identity(meta: &fs::Metadata) -> Result<String> {
    ensure!(meta.is_file(), "Expected a regular file");
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(meta.nlink() == 1, "File is shared through a hard link");
        Ok(format!(
            "{}:{}:{:?}",
            meta.dev(),
            meta.ino(),
            meta.created()?
        ))
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        ensure!(
            meta.file_attributes() & 0x400 == 0,
            "Refusing a reparse point"
        );
        Ok(format!("{}", meta.creation_time()))
    }
}

pub fn safe_relative(path: &Path) -> Result<()> {
    ensure!(
        !path.as_os_str().is_empty()
            && path.components().all(|c| matches!(c, Component::Normal(_))),
        "Unsafe payload path"
    );
    for part in path.iter() {
        let name = part.to_str().context("Invalid filename encoding")?;
        ensure!(
            !name.contains(['/', '\\', ':', '\0']) && name != "." && name != "..",
            "Unsafe filename"
        );
    }
    Ok(())
}

fn checked(root: &Path, relative: &Path, create_dirs: bool) -> Result<PathBuf> {
    safe_relative(relative)?;
    let canonical = root.canonicalize().with_context(|| {
        format!(
            "Download folder is unavailable at '{}'. Reconnect its drive to continue this download.",
            root.display()
        )
    })?;
    ensure!(
        canonical == root,
        "Download folder path changed at '{}'. Reconnect the original drive to continue this download.",
        root.display()
    );
    let mut dir = root.to_owned();
    for part in relative.parent().context("Missing parent")?.iter() {
        dir.push(part);
        if create_dirs && !dir.try_exists()? {
            fs::create_dir(&dir)?;
        }
        let meta = fs::symlink_metadata(&dir)?;
        ensure!(
            meta.is_dir() && dir.canonicalize()? == dir,
            "Unsafe payload directory"
        );
    }
    Ok(root.join(relative))
}

#[cfg(target_os = "macos")]
fn is_exfat(path: &Path) -> Result<bool> {
    use std::{
        ffi::{CStr, CString},
        os::unix::ffi::OsStrExt,
    };
    let name = CString::new(path.as_os_str().as_bytes())?;
    let mut info = std::mem::MaybeUninit::<libc::statfs>::uninit();
    // SAFETY: statfs initializes the output on success and returns a nul-terminated type.
    unsafe {
        if libc::statfs(name.as_ptr(), info.as_mut_ptr()) != 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        Ok(CStr::from_ptr(info.assume_init().f_fstypename.as_ptr())
            .to_bytes()
            .eq_ignore_ascii_case(b"exfat"))
    }
}

#[cfg(not(target_os = "macos"))]
fn is_exfat(_: &Path) -> Result<bool> {
    Ok(false)
}

#[derive(Debug)]
pub struct ExfatMismatch(pub PathBuf);
impl std::fmt::Display for ExfatMismatch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "File identity changed on exFAT: {}", self.0.display())
    }
}
impl std::error::Error for ExfatMismatch {}

// A remount can renumber the device and inode. Keep the original birth time
// (the third field of the saved Unix identity) as the continuity check.
fn same_creation(saved: &str, current: &str) -> bool {
    fn birth(identity: &str) -> Option<&str> {
        let mut fields = identity.splitn(3, ':');
        fields.next()?.parse::<u64>().ok()?;
        fields.next()?.parse::<u64>().ok()?;
        fields
            .next()
            .filter(|value| value.starts_with("SystemTime {"))
    }
    birth(saved).is_some_and(|time| Some(time) == birth(current))
}

impl OwnedFile {
    pub fn reserve(root: &Path, path: PathBuf) -> Result<Self> {
        let full = checked(root, &path, true)?;
        let file = fs::File::create_new(&full).with_context(|| {
            format!(
                "Cannot prepare download file '{}'. Check folder permissions and whether the file already exists.",
                full.display()
            )
        })?;
        Ok(Self {
            identity: identity(&file.metadata()?)?,
            resume_identity: None,
            path,
        })
    }
    fn inspect(&self, root: &Path) -> Result<(PathBuf, String, u64)> {
        let path = checked(root, &self.path, false)?;
        let metadata = fs::symlink_metadata(&path).with_context(|| {
            format!(
                "Downloaded file is unavailable at '{}'. Reconnect its drive or restore the file.",
                path.display()
            )
        })?;
        Ok((path, identity(&metadata)?, metadata.len()))
    }

    // Trash always requires the original reservation.
    pub fn verify(&self, root: &Path) -> Result<PathBuf> {
        let (path, current, _) = self.inspect(root)?;
        ensure!(
            current == self.identity,
            "File ownership changed. Remove from list to keep the files."
        );
        Ok(path)
    }

    pub fn verify_resume(&mut self, root: &Path, expected: u64, confirmed: bool) -> Result<u64> {
        let (path, current, size) = self.inspect(root)?;
        if current != self.identity && self.resume_identity.as_ref() != Some(&current) {
            ensure!(
                is_exfat(&path)?,
                "File ownership changed. Restore the original file before retrying."
            );
            ensure!(
                size <= expected,
                "File is larger than the torrent expects: {}",
                path.display()
            );
            let previous = self.resume_identity.as_ref().unwrap_or(&self.identity);
            if !confirmed && !same_creation(previous, &current) {
                return Err(ExfatMismatch(path).into());
            }
            self.resume_identity = Some(current);
        }
        Ok(size)
    }
}

pub fn kind(paths: &[PathBuf]) -> &'static str {
    if paths.iter().any(|p| {
        let name = p
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        name == "gameinfo.txt" || (name.starts_with("appmanifest_") && name.ends_with(".acf"))
    }) {
        return "Game";
    }
    if paths.len() > 1 {
        return "Folder";
    }
    let ext = paths
        .first()
        .and_then(|p| p.extension())
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "zip" | "tar" | "7z" | "rar" | "gz" | "xz" | "bz2" => "Archive",
        "mp4" | "mkv" | "avi" | "mov" | "webm" => "Video",
        "iso" | "dmg" | "img" => "Disc image",
        _ => "Unknown",
    }
}

pub fn resolve_component(name: &str) -> Result<&Path> {
    let path = Path::new(name);
    safe_relative(path)?;
    if path.components().count() != 1 {
        bail!("Invalid payload name");
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remount_requires_the_same_recorded_birth_time() {
        let saved = "123:456:SystemTime { tv_sec: 100, tv_nsec: 200 }";
        assert!(same_creation(
            saved,
            "987:654:SystemTime { tv_sec: 100, tv_nsec: 200 }"
        ));
        assert!(!same_creation(
            saved,
            "987:654:SystemTime { tv_sec: 100, tv_nsec: 201 }"
        ));
        assert!(!same_creation("missing", "missing"));
    }

    #[test]
    fn protects_collisions_and_replacements() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().canonicalize()?;
        let owned = OwnedFile::reserve(&root, "album/track".into())?;
        let path = owned.verify(&root)?;
        assert!(OwnedFile::reserve(&root, "album/track".into()).is_err());
        fs::rename(&path, root.join("original"))?;
        fs::write(path, "unrelated")?;
        assert!(owned.verify(&root).is_err());
        assert!(OwnedFile::reserve(&root, "../outside".into()).is_err());
        Ok(())
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "requires an exFAT test volume at HARDLINE_TEST_EXFAT"]
    fn exfat_resume_does_not_grant_trash_access() -> Result<()> {
        let tmp = tempfile::tempdir_in(std::env::var("HARDLINE_TEST_EXFAT")?)?;
        let root = tmp.path().canonicalize()?;
        assert!(is_exfat(&root)?);
        let mut file = OwnedFile::reserve(&root, "sample.bin".into())?;
        let path = file.verify(&root)?;
        fs::write(&path, b"partial")?;
        let birth = file.identity.splitn(3, ':').nth(2).unwrap();
        file.identity = format!("0:0:{birth}");
        assert!(file.verify_resume(&root, 4, false).is_err());
        assert_eq!(file.verify_resume(&root, 10, false)?, 7);
        assert!(file.verify(&root).is_err());
        file.resume_identity = None;
        file.identity = "0:0:SystemTime { tv_sec: 1, tv_nsec: 0 }".into();
        assert!(file.verify_resume(&root, 4, true).is_err());
        assert!(
            file.verify_resume(&root, 10, false)
                .unwrap_err()
                .is::<ExfatMismatch>()
        );
        assert_eq!(file.verify_resume(&root, 10, true)?, 7);
        let mut restored: OwnedFile = serde_json::from_slice(&serde_json::to_vec(&file)?)?;
        assert_eq!(restored.verify_resume(&root, 10, false)?, 7);
        assert!(restored.verify(&root).is_err());
        assert_eq!(fs::read(path)?, b"partial");
        Ok(())
    }

    #[test]
    fn explains_when_download_folder_is_unavailable() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().canonicalize()?;
        fs::remove_dir(&root)?;
        let error = OwnedFile::reserve(&root, "track.mkv".into()).err().unwrap();
        assert!(format!("{error:#}").contains("Reconnect its drive"));
        Ok(())
    }
}
