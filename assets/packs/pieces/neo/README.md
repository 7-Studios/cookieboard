# Piece pack: neo

Put the 12 piece images of this set in this folder. They are bundled with the
app (Vite asset import, see `src/utils/packs/pieces.ts`) and show up in
Settings › Appearance › Piece set as **neo**.

## Expected file names

One file per piece, `.svg` (preferred) or `.png`, names are case-insensitive:

| White | Black |
|---|---|
| `wK.svg` king   | `bK.svg` king   |
| `wQ.svg` queen  | `bQ.svg` queen  |
| `wR.svg` rook   | `bR.svg` rook   |
| `wB.svg` bishop | `bB.svg` bishop |
| `wN.svg` knight | `bN.svg` knight |
| `wP.svg` pawn   | `bP.svg` pawn   |

- When all 12 files are present, **neo becomes the default piece set** for new
  installs (users who already picked a set keep their choice).
- A pack with missing files is listed but cannot be selected.
- Images should be square; PNGs look best at 256×256 or larger.

The same layout works for your own packs without rebuilding the app:
`<app data>/pieces/<name>/wK.svg …` (Settings has an "Open pieces folder" button).
