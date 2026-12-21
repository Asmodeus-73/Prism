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
    /// File system (exFAT, FAT32, NTFS, APFS...), empty when unknown.
    fs: String,
    read_only: bool,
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
            let mut v = volume(d.name().to_string_lossy().trim(), mount, d.available_space(), d.total_space());
            v.fs = d.file_system().to_string_lossy().trim().to_string();
            v.read_only = d.is_read_only();
            out.push(v);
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
    Volume { name, mount: mount_s, free, total, fs: String::new(), read_only: false }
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

// ---- the memory cards of the library sidebar: list, contents, import, open, eject ----

/// Every removable volume plugged in now.
#[tauri::command]
pub async fn cartes_liste() -> Vec<Volume> {
    tauri::async_runtime::spawn_blocking(removable).await.unwrap_or_default()
}

const PHOTO_EXT: [&str; 13] = ["jpg", "jpeg", "png", "tif", "tiff", "heic", "heif", "hif", "avif", "webp", "jxl", "bmp", "psd"];
const RAW_EXT: [&str; 18] = [
    "dng", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "raf", "orf", "ori", "rw2", "pef", "3fr", "iiq", "x3f", "srw",
];
const VIDEO_EXT: [&str; 9] = ["mp4", "mov", "mts", "m2ts", "avi", "mxf", "insv", "lrv", "mkv"];
/// Files listed per card at most; the counts stay exact past it.
const MAX_LISTED: usize = 50_000;

/// 0 photo, 1 RAW, 2 video, None for anything else.
fn kind_of(name: &str) -> Option<u8> {
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    let e = ext.as_str();
    if PHOTO_EXT.contains(&e) {
        Some(0)
    } else if RAW_EXT.contains(&e) {
        Some(1)
    } else if VIDEO_EXT.contains(&e) {
        Some(2)
    } else {
        None
    }
}

fn is_trash(name: &str) -> bool {
    name == ".Trashes" || name == "$RECYCLE.BIN" || name == "RECYCLER" || name.starts_with(".Trash")
}

#[derive(Serialize, Debug)]
pub struct Fichier {
    /// Path from the root of the card, with / between folders.
    p: String,
    s: u64,
    /// Modification time (the camera writes the shot time), ms since 1970.
    m: f64,
    k: u8,
}

#[derive(Serialize, Debug, Default)]
pub struct Contenu {
    files: Vec<Fichier>,
    /// Counts and sizes per kind (photo, RAW, video), exact even past MAX_LISTED.
    count: [u64; 3],
    bytes: [u64; 3],
    other_files: u64,
    other_bytes: u64,
    /// Files the system moved to the card's own trash: they still take space.
    trash_files: u64,
    trash_bytes: u64,
    dcim: bool,
    /// The walk stopped at MAX_ENTRIES: the numbers cover part of the card.
    partial: bool,
}

fn scan(root: &Path) -> Contenu {
    let mut c = Contenu::default();
    let mut stack: Vec<(PathBuf, String, usize, bool)> = vec![(root.to_path_buf(), String::new(), 0, false)];
    let mut seen = 0usize;
    while let Some((dir, rel, depth, trash)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for entry in rd.flatten() {
            seen += 1;
            if seen > MAX_ENTRIES {
                c.partial = true;
                return c;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_dir() {
                if name == "System Volume Information" || depth >= MAX_DEPTH {
                    continue;
                }
                let in_trash = trash || (depth == 0 && is_trash(&name));
                if depth == 0 && name.eq_ignore_ascii_case("DCIM") {
                    c.dcim = true;
                }
                if name.starts_with('.') && !in_trash {
                    continue;
                }
                let r = if rel.is_empty() { name } else { format!("{rel}/{name}") };
                stack.push((entry.path(), r, depth + 1, in_trash));
            } else if ft.is_file() {
                let Ok(meta) = entry.metadata() else { continue };
                let size = meta.len();
                if trash {
                    c.trash_files += 1;
                    c.trash_bytes += size;
                    continue;
                }
                // ._IMG_0001.JPG: macOS resource forks, not photos
                match kind_of(&name).filter(|_| !name.starts_with("._")) {
                    Some(k) => {
                        c.count[k as usize] += 1;
                        c.bytes[k as usize] += size;
                        if c.files.len() < MAX_LISTED {
                            let m = meta
                                .modified()
                                .ok()
                                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                                .map_or(0.0, |d| d.as_millis() as f64);
                            let p = if rel.is_empty() { name } else { format!("{rel}/{name}") };
                            c.files.push(Fichier { p, s: size, m, k });
                        }
                    }
                    None => {
                        c.other_files += 1;
                        c.other_bytes += size;
                    }
                }
            }
        }
    }
    c
}

/// A removable volume plugged in now, by its mount point: no other place can be read through these commands.
fn plugged(mount: &str) -> Result<Volume, String> {
    removable().into_iter().find(|v| v.mount == mount).ok_or_else(|| "Carte absente".to_string())
}

#[derive(Serialize)]
pub struct Details {
    volume: Volume,
    #[serde(flatten)]
    contenu: Contenu,
}

/// What a card holds: its photos, RAW and videos with size and date, the rest and its trash.
#[tauri::command]
pub async fn carte_details(mount: String) -> Result<Details, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let volume = plugged(&mount)?;
        let contenu = scan(Path::new(&volume.mount));
        Ok(Details { volume, contenu })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A photo or RAW file of a plugged card, by its path from the root of the card; nothing else can be reached.
fn card_photo(mount: &str, path: &str) -> Result<PathBuf, String> {
    let v = plugged(mount)?;
    let root = std::fs::canonicalize(&v.mount).map_err(|e| e.to_string())?;
    let file = std::fs::canonicalize(root.join(path)).map_err(|e| e.to_string())?;
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !file.starts_with(&root) || !matches!(kind_of(&name), Some(0 | 1)) {
        return Err("Fichier hors de la carte".to_string());
    }
    Ok(file)
}

/// The bytes of one photo of a card, for the import into the library and the viewer.
#[tauri::command]
pub async fn carte_lire(mount: String, path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = card_photo(&mount, &path)?;
        std::fs::read(&file).map(tauri::ipc::Response::new).map_err(|e| format!("Lecture impossible : {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Largest slice read at once: the explorer reads the head of a file for its preview and its EXIF.
const MAX_SLICE: u64 = 16 << 20;

fn read_slice(file: &Path, start: u64, len: u64) -> std::io::Result<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(file)?;
    f.seek(SeekFrom::Start(start))?;
    let mut buf = Vec::with_capacity(len.min(MAX_SLICE) as usize);
    f.take(len.min(MAX_SLICE)).read_to_end(&mut buf)?;
    Ok(buf)
}

/// Part of a photo of a card (from `start`, `len` bytes at most): previews embedded in the RAW or JPEG, EXIF.
#[tauri::command]
pub async fn carte_plage(mount: String, path: String, start: u64, len: u64) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = card_photo(&mount, &path)?;
        read_slice(&file, start, len).map(tauri::ipc::Response::new).map_err(|e| format!("Lecture impossible : {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn command(program: &str) -> std::process::Command {
    #[allow(unused_mut)]
    let mut c = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashes
    }
    c
}

/// Windows drive root such as E:\ (the only shape passed to PowerShell).
fn drive_letter(mount: &str) -> Option<char> {
    let b = mount.as_bytes();
    (matches!(b.len(), 2 | 3) && b[0].is_ascii_alphabetic() && b[1] == b':' && (b.len() == 2 || b[2] == b'\\'))
        .then(|| b[0].to_ascii_uppercase() as char)
}

/// Shows the card in the Explorer, the Finder or the file manager.
#[tauri::command]
pub async fn carte_ouvrir(mount: String) -> Result<(), String> {
    let v = plugged(&mount)?;
    let program = if cfg!(windows) { "explorer" } else if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    command(program).arg(&v.mount).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Ejects the card, so that it can be pulled out without losing files.
#[tauri::command]
pub async fn carte_ejecter(mount: String) -> Result<(), String> {
    let v = plugged(&mount)?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = if cfg!(windows) {
            let d = drive_letter(&v.mount).ok_or("Lecteur inconnu")?;
            command("powershell")
                .args(["-NoProfile", "-NonInteractive", "-Command"])
                .arg(format!("(New-Object -ComObject Shell.Application).Namespace(17).ParseName('{d}:').InvokeVerb('Eject')"))
                .output()
        } else if cfg!(target_os = "macos") {
            command("diskutil").args(["eject", &v.mount]).output()
        } else {
            command("gio").args(["mount", "-e", &v.mount]).output()
        }
        .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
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
    fn scan_counts_kinds_and_trash() {
        let root = std::env::temp_dir().join(format!("prism-carte-scan-{}", std::process::id()));
        let dir = root.join("DCIM").join("100MSDCF");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(root.join("PRIVATE").join("M4ROOT")).unwrap();
        std::fs::create_dir_all(root.join(".Trashes").join("501")).unwrap();
        std::fs::write(dir.join("DSC00001.ARW"), b"123456").unwrap();
        std::fs::write(dir.join("DSC00001.JPG"), b"123").unwrap();
        std::fs::write(dir.join("._DSC00001.JPG"), b"1").unwrap();
        std::fs::write(root.join("PRIVATE").join("M4ROOT").join("C0001.MP4"), b"1234567890").unwrap();
        std::fs::write(root.join("PRIVATE").join("STATUS.BIN"), b"12").unwrap();
        std::fs::write(root.join(".Trashes").join("501").join("DSC00000.JPG"), b"1234").unwrap();
        let c = scan(&root);
        assert!(c.dcim && !c.partial);
        assert_eq!(c.count, [1, 1, 1]);
        assert_eq!(c.bytes, [3, 6, 10]);
        assert_eq!((c.other_files, c.other_bytes), (2, 3), "STATUS.BIN and the resource fork");
        assert_eq!((c.trash_files, c.trash_bytes), (1, 4));
        assert!(c.files.iter().any(|f| f.p == "DCIM/100MSDCF/DSC00001.ARW" && f.k == 1));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn slices_stop_at_the_end() {
        let f = std::env::temp_dir().join(format!("prism-carte-plage-{}.jpg", std::process::id()));
        std::fs::write(&f, b"0123456789").unwrap();
        assert_eq!(read_slice(&f, 2, 3).unwrap(), b"234");
        assert_eq!(read_slice(&f, 8, 100).unwrap(), b"89");
        assert!(read_slice(&f, 20, 4).unwrap().is_empty());
        std::fs::remove_file(&f).unwrap();
    }

    #[test]
    fn drive_letters_only() {
        assert_eq!(drive_letter("E:\\"), Some('E'));
        assert_eq!(drive_letter("f:"), Some('F'));
        assert_eq!(drive_letter("E:\\x"), None);
        assert_eq!(drive_letter("/Volumes/EOS_DIGITAL"), None);
        assert_eq!(drive_letter("E:');x"), None);
    }

    #[test]
    fn volume_name_falls_back_to_mount() {
        assert_eq!(volume("", Path::new("/media/x/CARTE"), 1, 2).name, "CARTE");
        assert_eq!(volume("EOS_DIGITAL", Path::new("E:\\"), 1, 2).name, "EOS_DIGITAL");
    }
}
