<br />
<div align="center">
  <img width="115" height="115" src="src-tauri/icons/icon.png" alt="CookieBoard logo">

<h3 align="center">CookieBoard</h3>

  <p align="center">
    A personal chess desktop app with chess.com-style UX, dressed in the Cookie design system.
  </p>
</div>

CookieBoard is a private fork of [En Croissant](https://github.com/franciscoBSalgueiro/en-croissant)
by Francisco Salgueiro and contributors, an open-source, cross-platform chess GUI. All of the chess
engine, database and analysis work comes from En Croissant; CookieBoard changes the look, the
navigation and a few analysis tools. Support the original project at
[encroissant.org](https://encroissant.org/support).

## Features (from En Croissant)

- Store and analyze your games from [lichess.org](https://lichess.org) and [chess.com](https://chess.com)
- Multi-engine analysis. Supports all UCI engines
- Prepare a repertoire and train it with spaced repetition
- Simple engine and database installation and management
- Absolute or partial position search in the database

## Building from source

Refer to the [Tauri documentation](https://tauri.app/start/prerequisites/) for the requirements on
your platform. CookieBoard uses pnpm (version in `package.json` `packageManager`).

```bash
git clone https://github.com/7CookiesStudio/CookieBoard
cd CookieBoard
pnpm install
pnpm build
```

The built app is `src-tauri/target/release/cookieboard.exe` (Windows). `pnpm tauri build` also
creates the installers. See `CLAUDE.md` for the project notes.

On first launch CookieBoard copies the data of an existing En Croissant install
(`org.encroissant.app`) into its own folder (`com.sevencookies.cookieboard`); the original is
never changed.

## License

GPL-3.0, like En Croissant. See [LICENSE](./LICENSE). Original copyright Francisco Salgueiro and
the En Croissant contributors.
