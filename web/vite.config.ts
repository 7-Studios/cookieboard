import { execFileSync } from "node:child_process";
import { copyFileSync, createReadStream, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const engine = "stockfish-19-lite-single";
const dir = resolve("node_modules/stockfish/bin");

export default defineConfig({
    plugins: [
        react(),
        {
            name: "browser-engine-assets",
            configureServer(server) {
                server.middlewares.use("/engine", (req, res, next) => {
                    const name = req.url?.slice(1);
                    if (name !== engine + ".js" && name !== engine + ".wasm") return next();
                    res.setHeader(
                        "Content-Type",
                        name.endsWith(".js") ? "text/javascript" : "application/wasm",
                    );
                    createReadStream(resolve(dir, name)).pipe(res);
                });
            },
            closeBundle() {
                const out = resolve("dist/engine");
                mkdirSync(out, { recursive: true });
                for (const name of [engine + ".js", engine + ".wasm"])
                    copyFileSync(resolve(dir, name), resolve(out, name));
                copyFileSync(resolve("../LICENSE"), resolve("dist/LICENSE"));
                copyFileSync(
                    resolve("photo-model-notice.txt"),
                    resolve("dist/photo-model-notice.txt"),
                );
                execFileSync("tar", [
                    "-czf",
                    resolve("dist/cookieboard-web-source.tar.gz"),
                    "-C",
                    resolve(".."),
                    "LICENSE",
                    "src/components/CookieBoardLogo.tsx",
                    "src/assets/fonts/Outfit-Variable.ttf",
                    "src/chessground/arrows.ts",
                    "src/styles/boardColors.ts",
                    "src/styles/chessgroundBaseOverride.css",
                    "src/styles/chessgroundColorsOverride.css",
                    "public/board/gray.svg",
                    "assets/packs/pieces/Neo",
                    "assets/packs/sounds/Default",
                    "src/utils/positionEditor.ts",
                    "src/utils/gameOutcome.ts",
                    "src/components/boards/GameOutcomeBadges.tsx",
                    "src/components/boards/GameOutcomeBadges.css",
                    "vercel.json",
                    "web/README.md",
                    "web/photo-model-notice.txt",
                    "web/index.html",
                    "web/package.json",
                    "web/package-lock.json",
                    "web/tsconfig.json",
                    "web/vite.config.ts",
                    "web/src",
                ]);
            },
        },
    ],
    resolve: {
        alias: { "/board/gray.svg": resolve("../public/board/gray.svg") },
        dedupe: ["chessops", "ts-pattern", "react", "react-dom"],
    },
    server: { fs: { allow: [resolve("..")] } },
    build: { target: "es2022" },
});
