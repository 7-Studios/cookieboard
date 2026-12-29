# CookieBoard

Fork of [En Croissant](https://github.com/franciscoBSalgueiro/en-croissant) (GPL-3.0) for Luka's personal use.

Goal: a chess desktop app with chess.com-style UX (left navigation, clear game tabs, friendly analysis) dressed in the **Cookie design system** shared with CookieRunner, CookieHouse, CookieFinance and CineCookie.

- Talk to Luka in Portuguese (pt-BR). Code, commits and PRs in English.
- Remotes: `origin` = 7-Studios/cookieboard (public), `upstream` = en-croissant. Never push to upstream.
- Default branch is `main`. Luka's rule: no pull requests; small commits pushed straight to `main`.
- Telemetry (PostHog) is removed; do not add analytics.
- Bundle identifier is `com.sevencookies.cookieboard`. On first launch `src-tauri/src/migration.rs` copies data from the old `org.encroissant.app` folder if the new one is empty (via a `.migrating` staging folder, rewriting engine paths in `engines.json`). On Windows it also copies the WebView2 localStorage (settings, tabs) before the webview starts, and `src/utils/legacyPaths.ts` then points stored paths at the new folder once. The app updates itself from CookieBoard's own releases: `tauri-plugin-updater` reads `latest.json` from `7-Studios/cookieboard/releases/latest` (public repo), which `release.yml` uploads (`includeUpdaterJson`) and signs with the `TAURI_PRIVATE_KEY` / `TAURI_KEY_PASSWORD` secrets; the public key is in `tauri.conf.json`. Only a published (non-draft) release counts as latest. When an update exists, `useAppUpdate` shows a caramel download button above Settings in the sidebar.

## Stack

Tauri 2 (Rust, `src-tauri/`) + React 19 + Mantine 9 + TanStack Router + Jotai. Board: chessground (`src/chessground`). Engines run through Rust (UCI).

## Commands

Requires pnpm 12 (`packageManager` field). Without a global install, prefix with `npx -y pnpm@12.15.0`.

```bash
pnpm install
pnpm dev            # tauri dev (needs Rust toolchain + Xcode CLT)
pnpm start-vite     # frontend only on http://localhost:1420 (Tauri APIs unavailable)
pnpm lint           # tsc --noEmit + oxlint
pnpm format         # oxfmt (CI runs oxfmt --check)
pnpm test           # vitest
pnpm build          # tauri build --no-bundle
```

`cargo check`/`cargo test` in `src-tauri` need `aixchess.duckdb_extension` (`pnpm prepare:aix-extension`), the bundled Stockfish (`pnpm prepare:stockfish`) and a built `dist/` (`pnpm build-vite`) first; `tauri dev`/`build` do both. The first release build takes ~11 min on Windows (DuckDB C++). On Windows, `oxfmt --check` flags every file when `core.autocrlf=true` (CRLF); that is not a real format issue.

After changing `src-tauri/icons`, run `cargo clean -p cookieboard --release` (in `src-tauri`) before building: the build script does not notice new icons and the exe keeps the old one.

To inspect the real app, launch the exe with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` and connect with Playwright `chromium.connectOverCDP("http://127.0.0.1:9222")`.

In the browser (`start-vite`) the app needs a mocked `window.__TAURI_INTERNALS__` to render; that is expected.

## Bundled Stockfish

The official universal Stockfish build ships next to the app's executable (`externalBin`, not on Linux). `src/data/stockfish.json` pins the version, tag, Elo and archive checksums; `scripts/prepare-stockfish.mjs` downloads it before each build and warns in the log when a newer Stockfish is out. To upgrade, edit that JSON (the GitHub API lists each asset's sha256 as `digest`); it adds ~80 MB to the installer and to every update.

`src/utils/bundledEngine.ts` adds it to `engines.json` when the list is read: only if there is no Stockfish yet, and once (removing it is final). Entries with `bundled: true` get the current path and version on every start, because the app's folder can change (macOS translocation) and updates replace the file.

## Translations

English (`src/translation/en-US.json`) is the source; other locales fall back to it (empty strings are ignored). CI runs `i18next-cli extract --ci`, which fails if extraction would change any file. After adding keys to `en-US.json` by hand, run `node_modules/.bin/i18next-cli extract` once: it only adds empty entries for the new keys to the other locales and drops keys no code uses. Keys built at runtime (`t("Weak.Theme." + theme)`) must match a `preservePatterns` entry in `i18next.config.ts`, or extraction deletes them. Do not pass a `count` option unless the key really needs plural forms: extraction turns such keys into `_one`/`_other` variants.

Luka uses the app in Brazilian Portuguese (`pt-BR.json`), which must stay complete: write its text together with every new English key (`translations.test.ts` fails otherwise) and never hardcode user-facing text in components. Vocabulary: motor (engine), lance (move), partida (game), relatório (report), base de dados (database), aba (tab), arquivo (file), variante (variation), ritmo de jogo (time control), adversário (opponent), chance perdida (Miss), erro grave (Blunder). Text the Rust side sends in English is translated in `src/utils/backendErrors.ts`.

## Release

Bump the version in `package.json`, `src-tauri/Cargo.toml` and `Cargo.lock`, push, then run `gh workflow run release.yml -f tag=vX.Y.Z -f platforms=all -f publish=true`. GitHub regularly has no free Apple Silicon runner and cancels that job after 15 minutes in the queue ("The job was not acquired by Runner of type hosted"); the workflow then tries again up to three times. If they all fail, rerun with `-f platforms=macos`. Only Windows x64 and Apple Silicon are released, built on their own machines (no Intel Mac). The Rust cache is only found with the same job name (`release`) and Rust version (`toolchain` in `build-release.yml`); changing either makes one release build from scratch (~30 min instead of ~7 on macOS). To finish a release whose tag commit is not the latest, pass `ref`.

## Release notes ("What's new")

`CHANGELOG.md` is a local, gitignored draft with one `## [x.y.z]` section per version (Added / Changed / Removed, written for players), in English and then, after a `<!-- pt-BR -->` line, in Portuguese (`### Adicionado` / `### Alterado` / `### Corrigido` / `### Removido`); the app shows the part in its language and the script below refuses notes without the Portuguese one. After the release workflow creates the release, run `node scripts/release-notes.ts x.y.z` to copy that section into the GitHub release body between `<!-- whats-new -->` markers. After an update, the app shows those notes once (`src/components/WhatsNew.tsx`, also Help → What's new), read from the update itself or from the GitHub release.

## Layout map

- `src/routes/__root.tsx` — app shell (AppShell, left nav width, custom title bar on Windows/Linux, menus)
- `src/components/Sidebar.tsx` — chess.com-style left navigation (collapsible, `sidebarCollapsedAtom`)
- `src/components/TopBar.tsx` — custom title bar (Windows/Linux only; macOS uses the native one)
- `src/components/tabs/` — game tabs (pills), Home (`NewTabHome.tsx`; `HOME_TAB` is always open and first, kept so by `tabsAtom`) and `BoardsPage.tsx` (two panes: `#left` board, `#topRight` panel)
- `src/components/boards/BoardPanel.tsx` — the single card beside every board (`PanelContent`, `PanelScroll`, `PanelMoves`); labelled actions sit under the board (`BoardControls.tsx`)
- `src/components/boards/BoardAnalysis.tsx` — analysis tabs: Review, Engines, Explore and the ⋯ menu. Review is `panels/analysis/report/GameReview.tsx` (summary, own mistakes, every move, full report)
- `src/components/boards/PlaySetup.tsx` — "Play the computer"; the strength of each level is in `src/utils/botLevels.ts`, tuned by matches between neighboring levels (`mistake_chance` is handled in `src-tauri/src/game.rs`)
- `src/components/boards/prep/` — playing a profile (own or an opponent's): `PrepPanel.tsx` (search, `Explorer.tsx` on the board itself, `ProfileView.tsx`), `TrainingPanel.tsx` during the game and `TrainingSummary.tsx` after it; `useTraining.ts` holds all the rules (aids, takeback, restart) and `useAssistance.ts` the evaluation, in a Stockfish of its own (`<tab>-assist`). State is in `src/state/training.ts`; which games make a profile (200, 60% rapid / 40% blitz, never bullet) in `src/utils/accounts/sample.ts`; the position memory in `src-tauri/src/memory.rs` and the prediction test in `profile_test.rs`. Training reports are not saved, so they never count as the player's games
- `src/components/home/GamesPage.tsx` — Games (`/games`): `DatabaseViewer.tsx` (filters, days), `GameRow.tsx` and its chart `GameCurve.tsx`; `src/components/home/AccountStats.tsx` — Stats (`/accounts`), overview in `PersonalCardPanels/StatsOverview.tsx`; accounts and the analysis queue open in a drawer, or alone from the sidebar (`?view=manage`, `?view=add`)
- `src/components/home/MistakesPage.tsx` — Puzzles (`/practice`), made from the player's own mistakes; also started from Stats: `PersonalCardPanels/StatsPractice.tsx` (the exercise), `src/utils/accounts/practice.ts` (reviews after 3 and 7 days, learned at the third time) and `practiceLines.ts` (why the move was an error and the follow-up moves, read from the saved report; without one the exercise still works); after the answer both sides move freely, with each move graded (`useMoveGrade.ts`, shared with the review in `gradeMove.ts`) and an evaluation bar (`usePositionScore.ts`)
- `src/components/home/warmup/` — the 10-minute warm-up before playing (`/warmup`, from the Home card): three levels that get harder, then the player's openings; positions, pace and scores in `src/utils/accounts/warmup.ts`, from the saved reports of the newest 100 games. A missed error is saved as a review with `hits: 0`, due in Puzzles at once
- `src/styles/theme.ts` — Mantine theme (`createCookieTheme`, `cookieCssVariablesResolver`)
- `src/styles/global.css` — `--cb-*` tokens, Outfit `@font-face`
- `src/assets/fonts/Outfit-Variable.ttf` — bundled font (OFL 1.1), no CDN
- `src/components/train/` — Train tab: mates (`Train.tsx`; no engine: `src/utils/mateTable.ts` solves each ending exactly in a worker, for the defence, the best move and the shortest mate; starts are in `src/utils/train.ts`) and openings (`OpeningTrain.tsx`, chosen in `OpeningPicker.tsx`). Openings are listed in `src/utils/trainOpenings.ts`; the opponent's move choice per level and session rules are in `src/utils/openingTrainer.ts`. `src/data/openingBook/<id>.json` is a precomputed Stockfish book (lazy-loaded, used before the live engine): after adding or changing an opening, rebuild it with `node scripts/build-opening-book.ts <stockfish path> [id]` (~2 min per opening at depth 18, 4 plies past the line).

## Design system (Cookie, CookieRunner base)

Dark only: Mantine `forceColorScheme="dark"`; there is no light theme. Single caramel accent, Outfit font, rounded cards, pill actions, soft shadows. Prefer `--cb-*` variables in CSS modules and Mantine props in TSX; do not hardcode new hex values.

| Token (`--cb-*`)                         | Value                             | Use                                               |
| ---------------------------------------- | --------------------------------- | ------------------------------------------------- |
| `bg`                                     | `#0C0D11`                         | app background (Mantine body, dark-9)             |
| `bg-elevated`                            | `#101116`                         | sidebar (dark-8)                                  |
| `surface`                                | `#15161B`                         | cards, panels (dark-7)                            |
| `surface-high`                           | `#1D1E24`                         | inputs, default buttons, active nav item (dark-6) |
| `hover`                                  | `#24252B`                         | hover (dark-5)                                    |
| `divider`                                | `#29282A`                         | borders (dark-4)                                  |
| `caramel`                                | `#DCA574`                         | primary (`caramel.5`), active markers             |
| `caramel-deep` / `caramel-light`         | `#A96E3F` / `#F1C99D`             | pressed / highlight                               |
| `text` / `text-secondary` / `text-muted` | `#F7F2EC` / `#BDB5AB` / `#77736E` | dark-0 / dark-2 (dimmed) / dark-3 (placeholder)   |
| `success` / `warning` / `error`          | `#7FC79A` / `#E5AD63` / `#E5484D` | states                                            |

Caramel palette (`caramel` in Mantine, index 0→9): `#FBF3EA #F5E3CF #F1C99D #EBBA89 #E3AE7E #DCA574 #C68D5B #A96E3F #8A5630 #6B4023`. `primaryShade` dark = 5. Text on filled caramel is dark (`autoContrast`).

- Radius: xs 10, sm 14, md 20, lg 28, xl 999 (pill). Default radius `xs`.
- Spacing: xs 8, sm 12, md 16, lg 24, xl 32 (`--cb-space-1..6` = 4/8/12/16/24/32).
- Shadow card: `0 12px 20px rgba(5, 3, 2, 0.34)`.
- Typography: Outfit 400/500/600/700; headings 700.
- Components: Button pill (`radius="xl"`, label 600); Card radius 20 + 1px divider border on `surface`; inputs radius 14; SegmentedControl/Badge pill; Modal radius 28; game tabs are pills (selected: `surface-high` + caramel border).
- Navigation: left sidebar 200px (64px collapsed). Active item = `surface-high` background, caramel icon and a 4px caramel marker on the left edge.

Full family notes: `../CookieBoard-design-notes.md`. Source tokens: `../cookierunner/app/src/main/java/me/lukavns/cookierunner/ui/theme/Theme.kt`, `../cookiehouse/src/core/theme/tokens.ts` (read only, never modify sibling projects).
