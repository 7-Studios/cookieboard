//! Game, event and player counts of each database, remembered across launches.
//!
//! Counting reads the whole file (about 5 s on every core for a 10-million-game database),
//! and the app lists every database when it opens and after each account sync.
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Counts {
    pub events: i32,
    pub games: i32,
    pub players: i32,
}

/// Size and modification time of the database and of its write-ahead log, where DuckDB
/// keeps recent changes until a checkpoint. Any change to the data changes one of them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fingerprint([Option<(u64, u64)>; 2]);

impl Fingerprint {
    pub fn of(path: &Path) -> Self {
        let mut wal = path.as_os_str().to_owned();
        wal.push(".wal");
        let stat = |path: &Path| {
            let meta = path.metadata().ok()?;
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            Some((meta.len(), modified.as_nanos() as u64))
        };
        Self([stat(path), stat(Path::new(&wal))])
    }
}

#[derive(Default)]
pub struct CountsCache {
    /// Where the counts are saved; None keeps them in memory only.
    file: Option<PathBuf>,
    entries: HashMap<String, (Fingerprint, Counts)>,
}

impl CountsCache {
    pub fn load(file: PathBuf) -> Self {
        let entries = std::fs::read(&file)
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default();
        Self {
            file: Some(file),
            entries,
        }
    }

    pub fn get(&self, key: &str, fingerprint: &Fingerprint) -> Option<Counts> {
        let (saved, counts) = self.entries.get(key)?;
        (saved == fingerprint).then_some(*counts)
    }

    /// Best effort: without the file, the counts are only read again on the next launch.
    pub fn insert(&mut self, key: String, fingerprint: Fingerprint, counts: Counts) {
        self.entries.insert(key, (fingerprint, counts));
        self.entries.retain(|path, _| Path::new(path).exists());
        let Some(file) = &self.file else { return };
        let saved = serde_json::to_vec(&self.entries)
            .map_err(std::io::Error::other)
            .and_then(|json| std::fs::write(file, json));
        if let Err(err) = saved {
            log::warn!("Could not save the database counts: {err}");
        }
    }

    pub fn remove(&mut self, key: &str) {
        self.entries.remove(key);
    }
}
