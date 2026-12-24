<br />
<div align="center">
  <img width="115" height="115" src="src-tauri/icons/icon.png" alt="CookieBoard logo">

<h3 align="center">CookieBoard</h3>

  <p align="center">
    A desktop chess application based on En Croissant, with a chess.com-style interface.
  </p>
</div>

## Overview

CookieBoard is a fork of [En Croissant](https://github.com/franciscoBSalgueiro/en-croissant), the
open-source, cross-platform chess GUI created by Francisco Salgueiro and its contributors. The
engine integration, game databases, repertoire training and analysis core all come from En
Croissant. CookieBoard changes the interface, the navigation and the game review tools.

If you find this software useful, please consider supporting the original project at
[encroissant.org](https://encroissant.org/support).

## What CookieBoard changes

- **Interface.** A dark theme built on the Cookie design system, a collapsible left sidebar and
  game tabs in the style of chess.com.
- **Game review.** Moves are classified into chess.com's ten Game Review categories (Brilliant,
  Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder), with per-player
  accuracy. Reports are saved with the game and reopened automatically; engine variations are
  classified as you explore them.
- **Board.** chess.com-style highlights, arrows and classification badges, a hover preview board
  for moves, and swappable piece, sound and icon packs.
- **Accounts.** chess.com and Lichess accounts are synced rather than fully re-downloaded. Each
  account keeps a configurable number of recent games plus all favorites.
- **Home.** A database viewer with game history cards, report accuracy and chess.com avatars.
- **Training.** A Train section with drills for basic endgame mates against Stockfish.
- **Stockfish included.** The official Stockfish build ships with the app, so analysis and playing
  the computer work right after installing.
- **Updates.** The app checks this repository's releases and offers new versions from the
  sidebar.

## Features inherited from En Croissant

- Store and analyze your games from [lichess.org](https://lichess.org) and
  [chess.com](https://chess.com)
- Multi-engine analysis with any UCI engine
- Repertoire preparation and spaced-repetition training
- Simple engine and database installation and management
- Absolute or partial position search in the database

## Download

Installers for Windows x64 and macOS on Apple Silicon are published on the
[Releases](https://github.com/7-Studios/cookieboard/releases) page. Once installed, the app
updates itself when a new release is available.

The macOS build is not signed or notarized with an Apple Developer ID. After moving CookieBoard to
the Applications folder, open it once, then go to **System Settings > Privacy & Security** and
choose **Open Anyway**. Alternatively, run:

```bash
xattr -dr com.apple.quarantine /Applications/CookieBoard.app
```

On first launch, CookieBoard copies the data of an existing En Croissant installation
(`org.encroissant.app`) into its own folder (`com.sevencookies.cookieboard`). The original data is
never modified.

## Building from source

See the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform. The
project uses pnpm; the required version is set in the `packageManager` field of `package.json`.

```bash
git clone https://github.com/7-Studios/cookieboard
cd cookieboard
pnpm install
pnpm tauri build
```

`pnpm dev` starts the app in development mode, `pnpm lint` runs the type checker and linter, and
`pnpm test` runs the test suite.

## License and credits

CookieBoard is distributed under the GNU General Public License v3.0, the same license as En
Croissant. See [LICENSE](./LICENSE).

The installers include the unmodified official build of
[Stockfish](https://github.com/official-stockfish/Stockfish), also under the GPL v3.0. Its
license, authors and a link to the source code of that version are installed with the app, in the
`stockfish-license` folder.

Original work copyright Francisco Salgueiro and the En Croissant contributors. CookieBoard is not
affiliated with or endorsed by En Croissant, chess.com or Lichess.
