//! One-time copy of app data from the upstream En Croissant identifier.
//!
//! CookieBoard uses its own bundle identifier (`com.sevencookies.cookieboard`)
//! so it never shares an install, data folder or updates with the official
//! En Croissant. On first launch, if the new app data folder is missing or
//! empty and the old `org.encroissant.app` folder exists, its contents are
//! copied (never moved) so databases, engines and puzzles carry over.

use std::fs;
use std::io;
use std::path::Path;

pub const LEGACY_IDENTIFIER: &str = "org.encroissant.app";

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

/// Copies `<data dir>/org.encroissant.app` into `new_data_dir` when the new
/// folder has no data yet. Errors are logged and never stop the app.
pub fn migrate_legacy_app_data(new_data_dir: &Path) {
    let Some(parent) = new_data_dir.parent() else {
        return;
    };
    let legacy_dir = parent.join(LEGACY_IDENTIFIER);
    if legacy_dir == new_data_dir || !legacy_dir.is_dir() || !is_missing_or_empty(new_data_dir) {
        return;
    }
    match copy_dir_recursive(&legacy_dir, new_data_dir) {
        Ok(count) => log::info!(
            "Copied {count} files from {} to {}",
            legacy_dir.display(),
            new_data_dir.display()
        ),
        Err(err) => log::warn!(
            "Failed to copy legacy app data from {}: {err}",
            legacy_dir.display()
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_legacy_folder_only_into_empty_target() {
        let base = std::env::temp_dir().join(format!("cb-migration-{}", std::process::id()));
        let legacy = base.join(LEGACY_IDENTIFIER);
        let new_dir = base.join("com.sevencookies.cookieboard");
        fs::create_dir_all(legacy.join("db")).unwrap();
        fs::write(legacy.join("db").join("a.db3"), b"x").unwrap();

        migrate_legacy_app_data(&new_dir);
        assert!(new_dir.join("db").join("a.db3").is_file());

        // A second run must not overwrite existing data.
        fs::write(new_dir.join("db").join("a.db3"), b"changed").unwrap();
        migrate_legacy_app_data(&new_dir);
        assert_eq!(fs::read(new_dir.join("db").join("a.db3")).unwrap(), b"changed");

        fs::remove_dir_all(&base).unwrap();
    }
}
