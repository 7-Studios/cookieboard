import i18n from "i18next";

/** Messages the Rust side sends (src-tauri/src), always in English, and their translations. */
const MESSAGES: Record<string, string> = {
    "No moves found": "Errors.Backend.NoMoves",
    "Missing reference database": "Board.Database.NoReference1",
    "No opening found": "Errors.Backend.NoOpening",
    "Players aren't the same. They have played against each other":
        "Errors.Backend.DifferentPlayers",
    "Game not in progress": "Errors.Backend.NoGame",
    "Engine not initialized": "Errors.Backend.EngineNotReady",
    "Engine disconnected": "Errors.Backend.EngineGone",
    "Analysis cancelled": "Errors.Backend.Cancelled",
    "The collection changed. Refresh and confirm deletion again.":
        "Errors.Backend.CollectionChanged",
    "Choose a different output file.": "Errors.Backend.SameFile",
    "The export destination must be a .pgn file.": "Errors.Backend.NotPgn",
    "The new database already exists. Choose another name.": "Errors.Backend.DatabaseExists",
    "The destination database no longer exists.": "Errors.Backend.DatabaseGone",
    "Image recognizer is unavailable": "Errors.Backend.NoRecognizer",
    "Image is empty": "Errors.Backend.EmptyImage",
};

/** Text of an error for the user: translated when known, otherwise as it came. */
export function translateError(error: unknown): string {
    const text = error instanceof Error ? error.message : String(error);
    const key = MESSAGES[text];
    return key ? i18n.t(key) : text;
}
