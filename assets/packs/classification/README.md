# Classification icon packs

One folder per pack, one file per Game Review category (`.svg` preferred, `.png` or
`.webp` also work, names are case-insensitive):

| File | Category |
|---|---|
| `brilliant` | Brilliant (!!) |
| `great` | Great (!) |
| `best` | Best (star) |
| `excellent` | Excellent (thumbs up) |
| `good` | Good (check) |
| `book` | Book (book) |
| `inaccuracy` | Inaccuracy (?!) |
| `mistake` | Mistake (?) |
| `miss` | Miss (X) |
| `blunder` | Blunder (??) |

- The app uses the first **complete** pack named `neo`, `chesscom` or `official`;
  otherwise `cookie` (CookieBoard's own icons, always complete). See
  `src/utils/packs/classification.ts`.
- Icons are round; keep a transparent background and square files (128×128 or SVG).
- `neo/` holds chess.com's Game Review icons that Luka received for personal use,
  cleaned up from `Chess.com-icon-set-main/IconsOnly` (dark screenshot background
  removed, centered, 128 px, circular alpha).
