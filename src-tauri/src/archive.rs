// Independent of the account databases, which may be rebuilt during sync.
use crate::{error::Error, AppState};
use duckdb::{params, Connection};
use tauri::Manager;

fn with_archive<T>(
    app: &tauri::AppHandle,
    state: &AppState,
    f: impl FnOnce(&Connection) -> Result<T, duckdb::Error>,
) -> Result<T, Error> {
    let mut slot = state.archive.lock().unwrap();
    if slot.is_none() {
        let path = app.path().app_data_dir()?;
        std::fs::create_dir_all(&path)?;
        let db = Connection::open(path.join("analysis.duckdb"))?;
        init(&db)?;
        *slot = Some(db);
    }
    Ok(f(slot.as_ref().unwrap())?)
}

fn init(db: &Connection) -> duckdb::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS summaries (
    hash VARCHAR, id VARCHAR, created VARCHAR, white DOUBLE, black DOUBLE, details VARCHAR, PRIMARY KEY(hash,id))")
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ReportScore {
    hash: String,
    id: String,
    created: String,
    white: Option<f64>,
    black: Option<f64>,
}

fn store(db: &Connection, score: ReportScore, details: String) -> duckdb::Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO summaries VALUES (?,?,?,?,?,?)",
        params![
            score.hash,
            score.id,
            score.created,
            score.white,
            score.black,
            details
        ],
    )?;
    Ok(())
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct MovePattern {
    moves: u32,
    #[serde(rename = "meanLoss")]
    mean_loss: Option<f64>,
    #[serde(rename = "averageCpLoss")]
    cp_loss: f64,
    counts: ErrorCounts,
    errors: Option<Vec<u32>>,
    final_win: Option<f64>,
    #[serde(rename = "missedTactics")]
    missed_tactics: Option<u32>,
    #[serde(rename = "hadWinningPosition")]
    had_winning_position: Option<bool>,
    #[serde(rename = "hadLosingPosition")]
    had_losing_position: Option<bool>,
    mistakes: Option<Vec<ErrorMove>>,
    /// One character per own move, in order: the index in CLASSIFICATIONS, or '-'.
    classes: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ErrorMove {
    ply: u32,
    fen: String,
    uci: String,
    san: String,
    best: Option<String>,
    #[serde(rename = "bestSan")]
    best_san: Option<String>,
    kind: String,
    theme: String,
    phase: String,
    #[serde(rename = "winBefore")]
    win_before: Option<f64>,
    #[serde(rename = "winAfter")]
    win_after: Option<f64>,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ErrorCounts {
    blunder: u32,
    mistake: u32,
    miss: Option<u32>,
    inaccuracy: Option<u32>,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SideAccuracy {
    white: Option<f64>,
    black: Option<f64>,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PhaseAccuracies {
    opening: SideAccuracy,
    middlegame: SideAccuracy,
    endgame: SideAccuracy,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct Patterns {
    white: MovePattern,
    black: MovePattern,
    phases: Option<PhaseAccuracies>,
    /// Version of the classification rules that made the summary.
    classifier: Option<u32>,
}

#[derive(serde::Serialize, specta::Type)]
pub struct IndexedScore {
    pub score: ReportScore,
    pub patterns: Option<Patterns>,
}

fn scores(db: &Connection) -> duckdb::Result<Vec<IndexedScore>> {
    let mut stmt=db.prepare("SELECT DISTINCT ON (hash) hash,id,created,white,black,details FROM summaries ORDER BY hash,created DESC,id DESC")?;
    let rows = stmt.query_map([], |r| {
        Ok(IndexedScore {
            patterns: serde_json::from_str(&r.get::<_, String>(5)?).ok(),
            score: ReportScore {
                hash: r.get(0)?,
                id: r.get(1)?,
                created: r.get(2)?,
                white: r.get(3)?,
                black: r.get(4)?,
            },
        })
    })?;
    rows.collect()
}

#[tauri::command]
#[specta::specta]
pub async fn report_index(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<IndexedScore>, Error> {
    with_archive(&app, &state, scores)
}

#[tauri::command]
#[specta::specta]
pub async fn store_summary(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    score: ReportScore,
    details: String,
) -> Result<(), Error> {
    with_archive(&app, &state, |db| store(db, score, details))
}

#[tauri::command]
#[specta::specta]
pub async fn forget_summary(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    hash: String,
    id: String,
) -> Result<(), Error> {
    with_archive(&app, &state, |db| {
        db.execute(
            "DELETE FROM summaries WHERE hash=? AND id=?",
            params![hash, id],
        )?;
        Ok(())
    })
}

#[tauri::command]
#[specta::specta]
pub async fn external_power() -> bool {
    #[cfg(target_os = "macos")]
    return std::process::Command::new("/usr/bin/pmset")
        .arg("-g")
        .arg("batt")
        .output()
        .is_ok_and(|o| {
            o.status.success()
                && String::from_utf8_lossy(&o.stdout).starts_with("Now drawing from 'AC Power'")
        });
    #[cfg(target_os = "windows")]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetSystemPowerStatus(status: *mut [u32; 3]) -> i32;
        }
        // SYSTEM_POWER_STATUS is 12 bytes, ACLineStatus is its first byte.
        let mut status = [0u32; 3];
        return unsafe { GetSystemPowerStatus(&mut status) != 0 && status[0] & 255 == 1 };
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let Ok(entries) = std::fs::read_dir("/sys/class/power_supply") else {
            return false;
        };
        let mut battery = false;
        for entry in entries.flatten() {
            let read = |key| std::fs::read_to_string(entry.path().join(key)).unwrap_or_default();
            if read("type").trim() == "Battery" {
                battery = true;
            } else if read("online").trim() == "1" {
                return true;
            }
        }
        !battery
    }
}

#[tauri::command]
#[specta::specta]
pub async fn report_details(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    hash: String,
) -> Result<Option<String>, Error> {
    with_archive(&app, &state, |db| {
        let mut stmt = db.prepare(
            "SELECT details FROM summaries WHERE hash=? ORDER BY created DESC,id DESC LIMIT 1",
        )?;
        let mut rows = stmt.query([hash])?;
        rows.next()?.map(|row| row.get(0)).transpose()
    })
}

#[derive(serde::Serialize, specta::Type)]
pub struct ReportFile {
    hash: String,
    name: String,
    bytes: f64,
}

#[tauri::command]
#[specta::specta]
pub async fn report_inventory(app: tauri::AppHandle) -> Result<Vec<ReportFile>, Error> {
    let path = app.path().app_data_dir()?.join("reports");
    let mut files = vec![];
    if !path.try_exists()? {
        return Ok(files);
    }
    for dir in path.read_dir()? {
        let dir = dir?;
        let hash = dir.file_name().to_string_lossy().into_owned();
        if !dir.file_type()?.is_dir()
            || hash.len() != 64
            || !hash.bytes().all(|c| c.is_ascii_hexdigit())
        {
            continue;
        }
        for item in dir.path().read_dir()? {
            let item = item?;
            let name = item.file_name().to_string_lossy().into_owned();
            if (name.ends_with(".json") || name.ends_with(".json.gz"))
                && item.file_type()?.is_file()
            {
                files.push(ReportFile {
                    hash: hash.clone(),
                    name,
                    bytes: item.metadata()?.len() as f64,
                });
            }
        }
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn latest_summary_per_line_preserves_zero_and_missing_scores() {
        let db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        for id in ["2", "1", "2"] {
            store(
                &db,
                ReportScore {
                    hash: "game".into(),
                    id: id.into(),
                    created: id.into(),
                    white: Some(0.),
                    black: None,
                },
                "{}".into(),
            )
            .unwrap();
        }
        let index = scores(&db).unwrap();
        assert_eq!(index.len(), 1);
        assert_eq!(index[0].score.id, "2");
        assert_eq!(index[0].score.white, Some(0.));
        assert_eq!(index[0].score.black, None);
    }
}
