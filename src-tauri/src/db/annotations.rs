use aix_chess_compression::{Decoder, EncodedGame, GameEvent};
use serde::{Deserialize, Serialize};
use shakmaty::{san::SanPlus, Chess, Position};
use std::collections::BTreeMap;

/// Render the new format's LOW-compressed move stream. Save the previous-move
/// position in each variation frame as well as the current position: sibling
/// variations branch from the same parent even after a nested variation ends.
pub fn decode_movetext(bytes: &[u8], fen: Option<&str>) -> Result<String, String> {
    let game = EncodedGame::from_bytes(bytes).map_err(|e| e.to_string())?;
    let Decoder::Naive(mut decoder) =
        Decoder::new_with_initial_fen(&game, fen).map_err(|e| e.to_string())?
    else {
        return Err("Database move trees require LOW compression".into());
    };
    let mut position = match fen {
        Some(fen) => super::pgn::chess_from_fen(fen)?,
        None => Chess::new(),
    };
    let mut previous: Option<Chess> = None;
    let mut stack = Vec::new();
    let mut output = Vec::new();
    let mut first_in_line = true;
    while let Some(event) = decoder.next_event() {
        match event.map_err(|e| e.to_string())? {
            GameEvent::Move(chess_move) => {
                if position.turn().is_white() || first_in_line {
                    output.push(format!(
                        "{}{}",
                        position.fullmoves(),
                        if position.turn().is_white() {
                            "."
                        } else {
                            "..."
                        }
                    ));
                }
                output.push(SanPlus::from_move(position.clone(), chess_move).to_string());
                previous = Some(position.clone());
                position.play_unchecked(chess_move);
                first_in_line = false;
            }
            GameEvent::StartVariation => {
                let branch = previous.clone().ok_or("Variation before any move")?;
                stack.push((position.clone(), previous.clone()));
                position = branch;
                decoder.set_position(position.clone());
                output.push("(".into());
                first_in_line = true;
            }
            GameEvent::EndVariation => {
                (position, previous) = stack.pop().ok_or("Unmatched variation end")?;
                decoder.set_position(position.clone());
                output.push(")".into());
                first_in_line = true;
            }
        }
    }
    if !stack.is_empty() {
        return Err("Unclosed variation in move tree".into());
    }
    Ok(output.join(" "))
}

/// Event zero is the game root. Every move and variation boundary advances the
/// event counter, so annotations in sibling variations never share an anchor.
/// The payload is rebuilt and stored together with movedata on every save.
#[derive(Default, Debug, Serialize, Deserialize)]
pub struct Annotations {
    pub events: BTreeMap<usize, Vec<Annotation>>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", content = "value")]
pub enum Annotation {
    Comment(String),
    Nag(u8),
}

impl Annotations {
    pub fn push(&mut self, event: usize, annotation: Annotation) {
        self.events.entry(event).or_default().push(annotation);
    }

    pub fn encode(&self) -> Option<Vec<u8>> {
        if self.events.is_empty() {
            return None;
        }
        let json = serde_json::to_vec(self).unwrap();
        Some(zstd::bulk::compress(&json, 3).expect("Failed to compress annotations"))
    }
}

fn decode(data: &[u8]) -> Result<Annotations, String> {
    let decoder = zstd::stream::read::Decoder::new(data).map_err(|e| e.to_string())?;
    serde_json::from_reader(std::io::BufReader::new(decoder)).map_err(|e| e.to_string())
}

/// Aix returns annotation-free PGN with whitespace-delimited move numbers and
/// SAN, and parentheses for variations. Reinsert annotations without touching
/// those move numbers (including custom starting positions).
pub fn restore_movetext(moves: &str, data: Option<&[u8]>) -> Result<String, String> {
    let Some(data) = data else {
        return Ok(moves.to_owned());
    };
    let annotations = decode(data)?;
    let mut output = String::new();
    let mut event = 0;
    append_annotations(&mut output, annotations.events.get(&event));
    let separated = moves.replace('(', " ( ").replace(')', " ) ");
    for token in separated.split_whitespace() {
        output.push_str(token);
        output.push(' ');
        if token == "(" || token == ")" || !token.ends_with('.') {
            event += 1;
            append_annotations(&mut output, annotations.events.get(&event));
        }
    }
    if annotations.events.keys().any(|anchor| *anchor > event) {
        return Err("Annotation anchor exceeds the encoded move tree".into());
    }
    Ok(output.trim().to_owned())
}

fn append_annotations(output: &mut String, annotations: Option<&Vec<Annotation>>) {
    for annotation in annotations.into_iter().flatten() {
        match annotation {
            Annotation::Comment(text) => {
                output.push('{');
                output.push_str(text);
                output.push_str("} ");
            }
            Annotation::Nag(nag) => output.push_str(&format!("${nag} ")),
        }
    }
}

pub fn write_tags(tags: &BTreeMap<String, String>) -> String {
    let mut output = String::new();
    // Keep the Seven Tag Roster first, then all optional tags.
    const ROSTER: [&str; 7] = ["Event", "Site", "Date", "Round", "White", "Black", "Result"];
    for name in ROSTER {
        if let Some(value) = tags.get(name) {
            write_tag(&mut output, name, value);
        }
    }
    for (name, value) in tags {
        if !ROSTER.contains(&name.as_str()) {
            write_tag(&mut output, name, value);
        }
    }
    output
}

fn write_tag(output: &mut String, name: &str, value: &str) {
    let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
    output.push_str(&format!("[{name} \"{escaped}\"]\n"));
}

/// The event number of each main-line move, in order. Moves and boundaries of
/// variations take event numbers too, so with them ply and event differ.
fn mainline_events(moves: &str) -> Vec<usize> {
    let mut events = vec![];
    let mut event = 0;
    let mut depth = 0;
    for token in moves
        .replace('(', " ( ")
        .replace(')', " ) ")
        .split_whitespace()
        .filter(|token| !token.ends_with('.'))
    {
        event += 1;
        match token {
            "(" => depth += 1,
            ")" => depth -= 1,
            _ if depth == 0 => events.push(event),
            _ => {}
        }
    }
    events
}

/// Account PGNs anchor each clock to the move that just finished. Games gain
/// variations when the player explores them (they save by themselves): `moves`
/// then gives the whole tree, so that only main-line clocks are read.
pub fn clock_info(
    data: &[u8],
    first: bool,
    plies: usize,
    control: &str,
    moves: impl FnOnce() -> Option<String>,
) -> (Vec<Option<f32>>, Option<f32>) {
    let Ok(mut notes) = decode(data) else {
        return (vec![], None);
    };
    if notes.events.keys().any(|&event| event > plies) {
        let events = moves().map(|m| mainline_events(&m)).unwrap_or_default();
        if events.len() != plies {
            return (vec![], None);
        }
        notes.events = events
            .iter()
            .enumerate()
            .filter_map(|(i, event)| Some((i + 1, notes.events.remove(event)?)))
            .collect();
    }
    let mut remaining = [None, None];
    let mut times = Vec::new();
    for (event, notes) in notes.events {
        if event == 0 {
            continue;
        }
        let clock = notes.iter().find_map(|note| {
            let Annotation::Comment(text) = note else {
                return None;
            };
            let raw = text.split_once("[%clk ")?.1.split_once(']')?.0;
            let mut parts = raw.trim().split(':');
            let h = parts.next()?.parse::<u32>().ok()?;
            let m = parts.next()?.parse::<u32>().ok()?;
            let s = parts.next()?.parse::<f32>().ok()?;
            (parts.next().is_none() && m < 60 && (0.0..60.0).contains(&s))
                .then_some(h as f32 * 3600.0 + m as f32 * 60.0 + s)
        });
        if event + 1 >= plies {
            remaining[event % 2] = clock;
        }
        if clock.is_some() && (event % 2 == 1) == first {
            let i = (event - 1) / 2;
            times.resize(i + 1, None);
            times[i] = clock;
        }
    }
    // Only an estimate: PGNs can omit time between the final move and resignation.
    let elapsed = (|| {
        let (base, increment) = control.split_once('+').unwrap_or((control, "0"));
        let secs = base.parse::<u32>().ok()? as f32 * 2.0
            + increment.parse::<u32>().ok()? as f32 * plies as f32
            - remaining[0]?
            - remaining[1]?;
        (secs > 0.0).then_some(secs)
    })();
    (times, elapsed)
}

#[cfg(test)]
mod clock_tests {
    use super::*;
    #[test]
    fn keeps_clock_gaps_and_separates_colors() {
        let mut notes = Annotations::default();
        for (n, clock) in [(1, "0:04:58.2"), (2, "0:05:00"), (5, "0:04:53")] {
            notes.push(n, Annotation::Comment(format!("[%clk {clock}]")));
        }
        let data = notes.encode().unwrap();
        assert_eq!(
            clock_info(&data, true, 5, "300", || None).0,
            vec![Some(298.2), None, Some(293.)]
        );
        assert_eq!(
            clock_info(&data, false, 5, "300", || None).0,
            vec![Some(300.)]
        );
        assert!(clock_info(&data, true, 4, "300", || None).0.is_empty());
        assert_eq!(clock_info(&data, true, 5, "300", || None).1, None);
        notes.push(4, Annotation::Comment("[%clk 0:04:55]".into()));
        assert_eq!(
            clock_info(&notes.encode().unwrap(), true, 5, "300+2", || None).1,
            Some(22.0)
        );
    }

    #[test]
    fn reads_main_line_clocks_of_games_with_variations() {
        // 1. e4 e5 2. Nf3 (2. Nc3 Nf6 (2... Nc6)) 2... Nc6
        let tree = "1.e4 e5 2.Nf3 ( 2.Nc3 Nf6 ( 2...Nc6 ) ) 2...Nc6".replace('.', ". ");
        let tree = tree.replace("2. . . ", "2... ");
        assert_eq!(mainline_events(&tree), vec![1, 2, 3, 11]);
        let mut notes = Annotations::default();
        for (n, clock) in [
            (1, "0:05:00"),
            (2, "0:04:59"),
            (3, "0:04:50"),
            (5, "0:00:01"),
            (11, "0:04:40"),
        ] {
            notes.push(n, Annotation::Comment(format!("[%clk {clock}]")));
        }
        let data = notes.encode().unwrap();
        let (white, elapsed) = clock_info(&data, true, 4, "300", || Some(tree.clone()));
        assert_eq!(white, vec![Some(300.), Some(290.)]);
        assert_eq!(elapsed, Some(30.));
        let black = clock_info(&data, false, 4, "300", || Some(tree)).0;
        assert_eq!(black, vec![Some(299.), Some(280.)]);
        assert!(clock_info(&data, true, 4, "300", || None).0.is_empty());
    }
}
