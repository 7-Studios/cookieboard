# CookieBoard Web

A standalone board for analysis in the browser. The analysis engine runs in a Web Worker. Photos are processed locally after the browser downloads the ChessQ model. The mobile camera button uses the operating system's image capture picker.

Run from the repository root:

```sh
npm ci --prefix web
npm run dev --prefix web
npm run build --prefix web
```

The Vercel configuration builds `web/dist`. The Vite build includes the single-threaded Stockfish.js WASM worker and the corresponding CookieBoard Web source archive. Upstream Stockfish.js source is linked in the app. ChessQ model authorship and weight-license notices are in `photo-model-notice.txt`.

When scanning a physical board, photograph from above, include the full grid, and mark the corners clockwise starting at the top left. Choose the color nearest the camera. Review the detected pieces and select the side to move before starting analysis.
