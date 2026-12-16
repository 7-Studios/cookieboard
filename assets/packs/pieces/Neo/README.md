# Piece pack: Neo

> **Luka — onde colocar os arquivos:** copie as 12 imagens (`wK.svg` … `bP.svg`)
> para **esta pasta** (`assets/packs/pieces/Neo/` no repositório) e gere o app de
> novo (`pnpm tauri build`). Para testar sem recompilar, use a pasta de usuário:
> `%APPDATA%\com.sevencookies.cookieboard\pieces\neo\` (botão "Open pieces folder"
> em Configurações › Aparência, depois "Reload"). Não baixe do site do chess.com.

Put the 12 piece images of this set in this folder. They are bundled with the
app (Vite asset import, see `src/utils/packs/pieces.ts`) and show up in
Settings › Appearance › Piece set as **Neo**.

## Expected file names

One file per piece, `.svg` (preferred) or `.png`, names are case-insensitive:

| White           | Black           |
| --------------- | --------------- |
| `wK.svg` king   | `bK.svg` king   |
| `wQ.svg` queen  | `bQ.svg` queen  |
| `wR.svg` rook   | `bR.svg` rook   |
| `wB.svg` bishop | `bB.svg` bishop |
| `wN.svg` knight | `bN.svg` knight |
| `wP.svg` pawn   | `bP.svg` pawn   |

- When all 12 files are present, **neo becomes the default piece set** for new
  installs (users who already picked a set keep their choice). Without it the
  default is **Merida** (GPLv2+), the free set closest to the Neo look.
- A pack with missing files is listed but cannot be selected.
- Images should be square; PNGs look best at 256×256 or larger.

The same layout works for your own packs without rebuilding the app:
`<app data>/pieces/<name>/wK.svg …` (Settings has an "Open pieces folder" button).
