//! Space left on the memory card (or external disk) a picked photo comes from.
//!
//! The page receives picked files from the system dialog without their path, so
//! the app looks for them by name, size and date on the removable volumes only,
//! and returns the space of the volume that holds one of them.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use sysinfo::{DiskRefreshKind, Disks};

/// Folders deeper than this are not searched (a camera card is DCIM/100CANON/IMG_0001.CR3).
const MAX_DEPTH: usize = 8;
/// Entries read per volume at most, so a large external disk does not stall the search.
const MAX_ENTRIES: usize = 200_000;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Volume {
    /// Volume name (EOS_DIGITAL, Untitled...), or its mount point when it has none.
    name: String,
    mount: String,
    free: u64,
    total: u64,
}

#[derive(Deserialize)]
pub struct Picked {
    name: String,
    size: u64,
    /// File.lastModified, in milliseconds since 1970.
    modified: Option<f64>,
}

/// Removable volumes (memory cards, USB drives, external disks), never the system disk.
fn removable() -> Vec<Volume> {
    let mut out = Vec::new();
    if let Ok(disks) = Disks::new_with_refreshed_list_specifics(DiskRefreshKind::nothing().with_storage()) {
        for d in disks.iter() {
            let mount = d.mount_point();
            if !d.is_removable() || mount == Path::new("/") || d.total_space() == 0 {
                continue;
            }
            out.push(volume(d.name().to_string_lossy().trim(), mount, d.available_space(), d.total_space()));
        }
    }
    // Debug builds: a folder that stands in for a card (tests on a computer without a card reader).
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("PRISM_CARTE_DIR") {
        out.push(volume("", Path::new(&dir), 1 << 30, 4 << 30));
    }
    out
}

fn volume(name: &str, mount: &Path, free: u64, total: u64) -> Volume {
    let mount_s = mount.to_string_lossy().into_owned();
    let name = if name.is_empty() {
        mount.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| mount_s.clone())
    } else {
        name.to_string()
    };
    Volume { name, mount: mount_s, free, total }
}

fn same_file(meta: &std::fs::Metadata, want: &Picked) -> bool {
    if meta.len() != want.size {
        return false;
    }
    let (Some(ms), Ok(t)) = (want.modified, meta.modified()) else { return true };
    let Ok(d) = t.duration_since(UNIX_EPOCH) else { return true };
    // FAT and exFAT cards keep the time to 2 seconds
    (d.as_millis() as f64 - ms).abs() <= 2000.0
}

/// True when one of the picked files is somewhere under `root`.
fn holds(root: &Path, files: &[Picked]) -> bool {
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.to_path_buf(), 0)];
    let mut seen = 0usize;
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for entry in rd.flatten() {
            seen += 1;
            if seen > MAX_ENTRIES {
                return false;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with('.') || name == "System Volume Information" || name == "$RECYCLE.BIN" {
                continue;
            }
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_dir() {
                if depth < MAX_DEPTH {
                    stack.push((entry.path(), depth + 1));
                }
            } else if ft.is_file() {
                for f in files.iter().filter(|f| f.name == name) {
                    if entry.metadata().is_ok_and(|m| same_file(&m, f)) {
                        return true;
                    }
                }
            }
        }
    }
    false
}

fn find(files: &[Picked]) -> Option<Volume> {
    if files.is_empty() {
        return None;
    }
    removable().into_iter().find(|v| holds(Path::new(&v.mount), files))
}

/// The removable volume that holds one of the picked files, with its free and total space; None otherwise.
#[tauri::command]
pub async fn carte_espace(files: Vec<Picked>) -> Option<Volume> {
    let files: Vec<Picked> = files.into_iter().take(5).collect();
    tauri::async_runtime::spawn_blocking(move || find(&files)).await.ok().flatten()
}

/// The same volume read again (space after a copy, or None once the card is ejected).
#[tauri::command]
pub async fn carte_volume(mount: String) -> Option<Volume> {
    tauri::async_runtime::spawn_blocking(move || removable().into_iter().find(|v| v.mount == mount))
        .await
        .ok()
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_by_name_size_and_date() {
        let root = std::env::temp_dir().join(format!("prism-carte-{}", std::process::id()));
        let dir = root.join("DCIM").join("100CANON");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(root.join(".Trashes")).unwrap();
        std::fs::write(dir.join("IMG_0001.CR3"), b"12345").unwrap();
        std::fs::write(root.join(".Trashes").join("IMG_0002.CR3"), b"123").unwrap();
        let ms = std::fs::metadata(dir.join("IMG_0001.CR3"))
            .unwrap()
            .modified()
            .unwrap()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as f64;
        let p = |name: &str, size, modified| Picked { name: name.into(), size, modified };
        assert!(holds(&root, &[p("IMG_0001.CR3", 5, Some(ms))]));
        assert!(holds(&root, &[p("IMG_0001.CR3", 5, None)]));
        assert!(!holds(&root, &[p("IMG_0001.CR3", 6, Some(ms))]), "other size");
        assert!(!holds(&root, &[p("IMG_0001.CR3", 5, Some(ms + 60_000.0))]), "other date");
        assert!(!holds(&root, &[p("IMG_0002.CR3", 3, None)]), "hidden folders are skipped");
        assert!(!holds(&root, &[p("img_0001.cr3", 5, None)]));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn volume_name_falls_back_to_mount() {
        assert_eq!(volume("", Path::new("/media/x/CARTE"), 1, 2).name, "CARTE");
        assert_eq!(volume("EOS_DIGITAL", Path::new("E:\\"), 1, 2).name, "EOS_DIGITAL");
    }
}
