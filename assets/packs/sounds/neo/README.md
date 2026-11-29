# Sound pack: neo

> **Luka — onde colocar os arquivos:** copie os sons (`move.mp3`, `capture.mp3`, …)
> para **esta pasta** (`assets/packs/sounds/neo/` no repositório) e gere o app de
> novo (`pnpm tauri build`). Para testar sem recompilar, use a pasta de usuário:
> `%APPDATA%\com.sevencookies.cookieboard\sounds\neo\` (botão "Open sounds folder"
> em Configurações › Som, depois "Reload"). Não baixe do site do chess.com.

Put the sound files of this pack in this folder. They are bundled with the
app (Vite asset import, see `src/utils/packs/sounds.ts`) and show up in
Settings › Sound › Sound collection as **neo** (a folder named `chesscom`
works the same way).

## Expected file names

`.mp3` (preferred), `.ogg` or `.wav`; names are case-insensitive.

| File | Played when |
|---|---|
| `move.mp3` | a move is made (**required**: every missing sound falls back to it) |
| `move-opponent.mp3` | the opponent moves (optional) |
| `capture.mp3` | a piece is captured |
| `check.mp3` | a move gives check (a capturing check falls back to `capture`) |
| `castle.mp3` | castling |
| `promote.mp3` | pawn promotion |
| `game-start.mp3` | a game against an engine/friend starts |
| `game-end.mp3` | checkmate, stalemate or the game ends |
| `illegal.mp3` | an illegal move is attempted |
| `premove.mp3` | a premove is set |
| `notify.mp3` | general notification |
| `low-time.mp3` | your clock drops under 10 seconds |

Legacy names `Move.mp3`, `Capture.mp3`, `Check.mp3` and `Castles.mp3` are
also accepted.

- When this pack has at least `move`, `capture`, `check`, `castle` and
  `promote`, it becomes the **default sound collection** for new installs.
- Missing sounds fall back in this order: the event itself, the next event of
  the move (game end → check → promote → capture → castle), then `move`.

Your own packs: `<app data>/sounds/<name>/move.mp3 …` (Settings has an
"Open sounds folder" button).
