//! One-time copy of app data from the upstream En Croissant identifier.
//!
//! CookieBoard uses its own bundle identifier (`com.sevencookies.cookieboard`)
//! so it never shares an install, data folder or updates with the official
//! En Croissant. On first launch, if the new app data folder is missing or
//! empty and the old `org.encroissant.app` folder exists, its contents are
//! copied (never moved) so databases, engines and puzzles carry over.
//!
//! - The copy goes to a `<new>.migrating` staging folder that is renamed into
//!   place only once it is complete, so a crash or a full disk never leaves a
//!   half-copied folder that would block a retry on the next launch.
//! - `engines/engines.json` stores absolute engine paths; the ones inside the
//!   old folder are rewritten to the copied files.
//! - On Windows the WebView2 localStorage (all app settings, open tabs) lives
//!   under the local app data folder and is copied before the webview starts
//!   (see [`migrate_legacy_webview_storage`]).

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const LEGACY_IDENTIFIER: &str = "org.encroissant.app";
/// Must match `identifier` in `tauri.conf.json` (checked by a test).
pub const IDENTIFIER: &str = "com.sevencookies.cookieboard";

fn is_missing_or_empty(dir: &Path) -> bool {
    match fs::read_dir(dir) {
        Ok(mut entries) => entries.next().is_none(),
        Err(_) => true,
    }
}

fn copy_dir_recursive(from: &Path, to: &Path) -> io::Result<u64> {
    fs::create_dir_all(to)?;
    let mut copied = 0;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let target = to.join(entry.file_name());
        if file_type.is_dir() {
            copied += copy_dir_recursive(&entry.path(), &target)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target)?;
            copied += 1;
        }
        // Symlinks are skipped on purpose.
    }
    Ok(copied)
}

fn sibling_with_suffix(dir: &Path, suffix: &str) -> Option<PathBuf> {
    let mut name: OsString = dir.file_name()?.to_owned();
    name.push(suffix);
    Some(dir.with_file_name(name))
}

/// Points engine paths that live inside `legacy_dir` at the same file under
/// `new_dir`. Engines installed elsewhere are left alone. Returns how many
/// paths changed.
fn rewrite_engine_paths(engines_json: &Path, legacy_dir: &Path, new_dir: &Path) -> io::Result<usize> {
    let text = match fs::read_to_string(engines_json) {
        Ok(text) => text,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(err) => return Err(err),
    };
    let mut engines: serde_json::Value = serde_json::from_str(&text)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    let mut changed = 0;
    if let Some(list) = engines.as_array_mut() {
        for engine in list {
            let Some(path) = engine.get("path").and_then(|p| p.as_str()) else {
                continue;
            };
            if let Ok(rest) = Path::new(path).strip_prefix(legacy_dir) {
                let new_path = new_dir.join(rest).to_string_lossy().into_owned();
                engine["path"] = serde_json::Value::String(new_path);
                changed += 1;
            }
        }
    }
    if changed > 0 {
        let pretty = serde_json::to_string_pretty(&engines)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        fs::write(engines_json, pretty)?;
    }
    Ok(changed)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Nothing to do: no legacy folder, or the new folder already has data.
    Skipped,
    Copied { files: u64, engine_paths: usize },
}

/// Copies `<parent>/org.encroissant.app` into `new_data_dir` when the new
/// folder has no data yet.
pub fn try_migrate_legacy_app_data(new_data_dir: &Path) -> io::Result<Outcome> {
    let Some(parent) = new_data_dir.parent() else {
        return Ok(Outcome::Skipped);
    };
    let legacy_dir = parent.join(LEGACY_IDENTIFIER);
    if legacy_dir == new_data_dir || !legacy_dir.is_dir() || !is_missing_or_empty(new_data_dir) {
        return Ok(Outcome::Skipped);
    }
    let staging = sibling_with_suffix(new_data_dir, ".migrating")
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no folder name"))?;
    if staging.exists() {
        // Left over from an interrupted launch.
        fs::remove_dir_all(&staging)?;
    }

    let result = (|| {
        let files = copy_dir_recursive(&legacy_dir, &staging)?;
        let engine_paths = rewrite_engine_paths(
            &staging.join("engines").join("engines.json"),
            &legacy_dir,
            new_data_dir,
        )
        .unwrap_or_else(|err| {
            log::warn!("Could not update engine paths after migration: {err}");
            0
        });
        if new_data_dir.exists() {
            // Empty (checked above); a rename cannot replace a folder on Windows.
            fs::remove_dir(new_data_dir)?;
        }
        fs::rename(&staging, new_data_dir)?;
        Ok(Outcome::Copied {
            files,
            engine_paths,
        })
    })();

    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result
}

/// Startup entry point. Errors are logged and never stop the app.
pub fn migrate_legacy_app_data(new_data_dir: &Path) {
    let started = std::time::Instant::now();
    match try_migrate_legacy_app_data(new_data_dir) {
        Ok(Outcome::Skipped) => {}
        Ok(Outcome::Copied {
            files,
            engine_paths,
        }) => log::info!(
            "Copied {files} files from {} to {} in {:.1?} ({engine_paths} engine paths updated)",
            new_data_dir.with_file_name(LEGACY_IDENTIFIER).display(),
            new_data_dir.display(),
            started.elapsed()
        ),
        Err(err) => log::warn!("Failed to copy legacy app data: {err}"),
    }
}

/// WebView2 user data folder inside a local app data folder.
const WEBVIEW_DIR: &str = "EBWebView";
const LOCAL_STORAGE: [&str; 2] = ["Default", "Local Storage"];

/// Copies the old WebView2 localStorage (settings, tabs, recent files) into
/// `new_local_dir` when CookieBoard's webview profile does not exist yet.
/// Must run before the webview is created, so it is called before the Tauri
/// builder (setup runs after the main window exists).
pub fn try_migrate_legacy_webview_storage(new_local_dir: &Path) -> io::Result<Option<u64>> {
    let Some(parent) = new_local_dir.parent() else {
        return Ok(None);
    };
    let from = LOCAL_STORAGE
        .iter()
        .fold(parent.join(LEGACY_IDENTIFIER).join(WEBVIEW_DIR), |p, c| p.join(c));
    let new_webview = new_local_dir.join(WEBVIEW_DIR);
    if !from.is_dir() || new_webview.exists() {
        return Ok(None);
    }
    let staging = sibling_with_suffix(&new_webview, ".migrating")
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no folder name"))?;
    if staging.exists() {
        fs::remove_dir_all(&staging)?;
    }
    let staged_to = LOCAL_STORAGE.iter().fold(staging.clone(), |p, c| p.join(c));
    let result = copy_dir_recursive(&from, &staged_to).and_then(|n| {
        fs::rename(&staging, &new_webview)?;
        Ok(n)
    });
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result.map(Some)
}

/// Windows only: `%LOCALAPPDATA%\com.sevencookies.cookieboard`, the folder
/// Tauri gives WebView2 as its user data folder.
pub fn migrate_legacy_webview_storage() {
    #[cfg(windows)]
    {
        let Some(local) = std::env::var_os("LOCALAPPDATA") else {
            return;
        };
        let new_local_dir = PathBuf::from(local).join(IDENTIFIER);
        match try_migrate_legacy_webview_storage(&new_local_dir) {
            Ok(Some(files)) => {
                // The logger is not up yet.
                eprintln!("Copied {files} localStorage files from {LEGACY_IDENTIFIER}")
            }
            Ok(None) => {}
            Err(err) => eprintln!("Failed to copy legacy localStorage: {err}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempBase(PathBuf);
    impl TempBase {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("cb-migration-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempBase(dir)
        }
    }
    impl Drop for TempBase {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// A legacy folder shaped like a real En Croissant install.
    fn fake_legacy(base: &Path) -> PathBuf {
        let legacy = base.join(LEGACY_IDENTIFIER);
        fs::create_dir_all(legacy.join("db")).unwrap();
        fs::create_dir_all(legacy.join("puzzles")).unwrap();
        fs::create_dir_all(legacy.join("engines").join("stockfish")).unwrap();
        fs::write(legacy.join("db").join("Games.db3"), b"sqlite").unwrap();
        fs::write(legacy.join("db").join("Big.duckdb"), vec![7u8; 64 * 1024]).unwrap();
        fs::write(legacy.join("puzzles").join("puzzles.db3"), b"p").unwrap();
        fs::write(legacy.join(".window-state.json"), b"{}").unwrap();
        let sf = legacy.join("engines").join("stockfish").join("stockfish.exe");
        fs::write(&sf, b"MZ").unwrap();
        let engines = serde_json::json!([
            { "type": "local", "name": "Stockfish", "path": sf.to_string_lossy(), "settings": [{"name": "Hash", "value": 4096}] },
            { "type": "local", "name": "Leela", "path": "C:\\Users\\Someone\\Documents\\LC0\\lc0.exe" },
            { "type": "lichess", "name": "Cloud" }
        ]);
        fs::write(
            legacy.join("engines").join("engines.json"),
            serde_json::to_string_pretty(&engines).unwrap(),
        )
        .unwrap();
        legacy
    }

    #[test]
    fn identifier_matches_tauri_config() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], IDENTIFIER);
    }

    #[test]
    fn copies_everything_and_rewrites_engine_paths() {
        let base = TempBase::new("full");
        let legacy = fake_legacy(&base.0);
        let new_dir = base.0.join(IDENTIFIER);

        let outcome = try_migrate_legacy_app_data(&new_dir).unwrap();
        assert_eq!(outcome, Outcome::Copied { files: 6, engine_paths: 1 });

        assert_eq!(fs::read(new_dir.join("db").join("Games.db3")).unwrap(), b"sqlite");
        assert_eq!(fs::read(new_dir.join("db").join("Big.duckdb")).unwrap().len(), 64 * 1024);
        assert!(new_dir.join("puzzles").join("puzzles.db3").is_file());
        assert!(new_dir.join(".window-state.json").is_file());
        assert!(!sibling_with_suffix(&new_dir, ".migrating").unwrap().exists());

        let engines: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(new_dir.join("engines").join("engines.json")).unwrap())
                .unwrap();
        let sf_path = engines[0]["path"].as_str().unwrap();
        assert_eq!(Path::new(sf_path), new_dir.join("engines").join("stockfish").join("stockfish.exe"));
        assert!(Path::new(sf_path).is_file());
        assert_eq!(engines[0]["settings"][0]["value"], 4096);
        assert_eq!(engines[1]["path"], "C:\\Users\\Someone\\Documents\\LC0\\lc0.exe");
        assert_eq!(engines[2]["type"], "lichess");

        // The legacy folder is untouched (copy, never move).
        assert!(legacy.join("db").join("Games.db3").is_file());
        let old: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(legacy.join("engines").join("engines.json")).unwrap())
                .unwrap();
        assert!(Path::new(old[0]["path"].as_str().unwrap()).starts_with(&legacy));
    }

    #[test]
    fn is_idempotent_and_never_overwrites() {
        let base = TempBase::new("idem");
        fake_legacy(&base.0);
        let new_dir = base.0.join(IDENTIFIER);

        assert!(matches!(try_migrate_legacy_app_data(&new_dir).unwrap(), Outcome::Copied { .. }));
        fs::write(new_dir.join("db").join("Games.db3"), b"changed").unwrap();
        fs::write(base.0.join(LEGACY_IDENTIFIER).join("db").join("New.db3"), b"n").unwrap();

        assert_eq!(try_migrate_legacy_app_data(&new_dir).unwrap(), Outcome::Skipped);
        assert_eq!(fs::read(new_dir.join("db").join("Games.db3")).unwrap(), b"changed");
        assert!(!new_dir.join("db").join("New.db3").exists());
    }

    #[test]
    fn fills_an_existing_empty_folder_and_clears_stale_staging() {
        let base = TempBase::new("empty");
        fake_legacy(&base.0);
        let new_dir = base.0.join(IDENTIFIER);
        fs::create_dir_all(&new_dir).unwrap();
        let staging = sibling_with_suffix(&new_dir, ".migrating").unwrap();
        fs::create_dir_all(staging.join("db")).unwrap();
        fs::write(staging.join("db").join("half.db3"), b"partial").unwrap();

        assert!(matches!(try_migrate_legacy_app_data(&new_dir).unwrap(), Outcome::Copied { .. }));
        assert!(new_dir.join("db").join("Games.db3").is_file());
        assert!(!new_dir.join("db").join("half.db3").exists());
        assert!(!staging.exists());
    }

    #[test]
    fn skips_without_legacy_folder_or_with_existing_data() {
        let base = TempBase::new("skip");
        let new_dir = base.0.join(IDENTIFIER);
        assert_eq!(try_migrate_legacy_app_data(&new_dir).unwrap(), Outcome::Skipped);
        assert!(!new_dir.exists());

        fake_legacy(&base.0);
        fs::create_dir_all(new_dir.join("db")).unwrap();
        assert_eq!(try_migrate_legacy_app_data(&new_dir).unwrap(), Outcome::Skipped);
        assert!(!new_dir.join("db").join("Games.db3").exists());
    }

    #[test]
    fn copies_webview_local_storage_once() {
        let base = TempBase::new("webview");
        let old_ls = base.0.join(LEGACY_IDENTIFIER).join("EBWebView").join("Default").join("Local Storage");
        fs::create_dir_all(old_ls.join("leveldb")).unwrap();
        fs::write(old_ls.join("leveldb").join("000003.log"), b"settings").unwrap();
        fs::create_dir_all(base.0.join(LEGACY_IDENTIFIER).join("EBWebView").join("Default").join("Cache")).unwrap();
        let new_local = base.0.join(IDENTIFIER);

        assert_eq!(try_migrate_legacy_webview_storage(&new_local).unwrap(), Some(1));
        let new_ls = new_local.join("EBWebView").join("Default").join("Local Storage");
        assert_eq!(fs::read(new_ls.join("leveldb").join("000003.log")).unwrap(), b"settings");
        assert!(!new_local.join("EBWebView").join("Default").join("Cache").exists());

        // Once CookieBoard has its own profile, it is never touched again.
        fs::write(new_ls.join("leveldb").join("000003.log"), b"mine").unwrap();
        assert_eq!(try_migrate_legacy_webview_storage(&new_local).unwrap(), None);
        assert_eq!(fs::read(new_ls.join("leveldb").join("000003.log")).unwrap(), b"mine");
    }
}
