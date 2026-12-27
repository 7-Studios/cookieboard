import { INITIAL_FEN } from "chessops/fen";
import { expect, test, vi } from "vitest";
import { loadOpponent, parseOpponent } from "@/utils/accounts/opponent";
import { DEFAULT_SAMPLE } from "@/utils/accounts/sample";

vi.mock("@/utils/accounts/monthCache", () => ({
    readMonth: async () => null,
    writeMonth: async () => {},
}));

const pgn = `[Event "Live"]
[White "Alice"]
[Black "Bob"]
[BlackElo "1350"]
[TimeControl "300"]
[Date "2026.03.01"]
[Result "0-1"]

1. e4 {[%clk 0:04:58]} c5 {[%clk 0:04:55]} 2. Nf3 d6 0-1`;
const signal = () => new AbortController().signal;
/** A different game on each day of a month. */
const month = (at: string, n: number, control = "300") =>
    Array.from({ length: n }, (_, i) =>
        pgn
            .replace("2026.03.01", `${at}.${String((i % 28) + 1).padStart(2, "0")}`)
            .replace('[TimeControl "300"]', `[TimeControl "${control}"]\n[Link "${at}/${i}"]`),
    );

test("a public profile keeps just the requested player's clock, rating, moves and results", () => {
    const data = parseOpponent(
        "Chess.com",
        "BOB",
        [
            pgn,
            pgn,
            pgn.replace("Bob", "Other"),
            pgn.replace("c5", "c8"),
            pgn.replaceAll("0-1", "*"),
            pgn.replace('[Event "Live"]', '[Event "Live"]\n[Variant "Atomic"]'),
        ].join("\n\n"),
    );
    expect(data.games).toHaveLength(1);
    expect(data.games[0]).toMatchObject({
        player_elo: 1350,
        is_player_white: false,
        clocks: [295, null],
        result: "Won",
    });
    expect([...data.lines.values()]).toEqual([INITIAL_FEN + "\ne2e4 c7c5 g1f3 d7d6"]);
});

test("requests are explicit, validate the username and report rate limits", async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 429 }));
    const run = (name: string) => loadOpponent("Lichess", name, DEFAULT_SAMPLE, signal(), request);
    await expect(run("../bad")).rejects.toMatchObject({ reason: "invalid" });
    expect(request).not.toHaveBeenCalled();
    await expect(run("Bob")).rejects.toMatchObject({ reason: "rate" });
});

test("Chess.com months are asked for at our own address, back until the sample is full", async () => {
    const urls: string[] = [];
    const months: Record<string, string[]> = {
        "2026/03": month("2026.03", 90),
        "2026/02": month("2026.02", 130, "600"),
        "2026/01": month("2026.01", 90),
    };
    const data = await loadOpponent("Chess.com", "Bob", DEFAULT_SAMPLE, signal(), async (url) => {
        urls.push(String(url));
        const at = String(url).slice(-7);
        return Response.json(
            urls.length === 1
                ? { archives: Object.keys(months).map((m) => "https://other.example/" + m) }
                : { games: months[at].map((pgn) => ({ rules: "chess", pgn })) },
        );
    });
    expect(urls.slice(1)).toEqual([
        "https://api.chess.com/pub/player/bob/games/2026/03",
        "https://api.chess.com/pub/player/bob/games/2026/02",
    ]);
    expect(data).toMatchObject({ stop: "complete", player: "Bob", site: "Chess.com" });
    expect(data.games).toHaveLength(220);
});

test("a history without rapid or blitz games is reported as empty, one that ends as exhausted", async () => {
    const answer = (games: string[]) => async (url: string | URL | Request) =>
        Response.json(
            String(url).endsWith("archives")
                ? { archives: ["https://api.chess.com/2025/05"] }
                : { games: games.map((pgn) => ({ rules: "chess", pgn })) },
        );
    await expect(
        loadOpponent(
            "Chess.com",
            "Bullety",
            DEFAULT_SAMPLE,
            signal(),
            answer(month("2025.05", 5, "60").map((p) => p.replace("Bob", "Bullety"))),
        ),
    ).rejects.toMatchObject({ reason: "empty" });
    const few = await loadOpponent(
        "Chess.com",
        "Fewy",
        DEFAULT_SAMPLE,
        signal(),
        answer(month("2025.05", 5).map((p) => p.replace("Bob", "Fewy"))),
    );
    expect(few).toMatchObject({ stop: "exhausted" });
});

test("Lichess is asked for each speed on its own, and a cancelled search stops", async () => {
    const asked: string[] = [];
    const request = async (url: string | URL | Request) => {
        const speed = new URL(String(url)).searchParams.get("perfType")!;
        asked.push(speed);
        return new Response(month("2026.03", 5, speed === "rapid" ? "600" : "300").join("\n\n"));
    };
    const data = await loadOpponent("Lichess", "Bob", DEFAULT_SAMPLE, signal(), request);
    expect(asked).toEqual(["rapid", "blitz"]);
    expect(data.stop).toBe("exhausted");
    const task = new AbortController();
    await expect(
        loadOpponent("Lichess", "Bobby", DEFAULT_SAMPLE, task.signal, async () => {
            task.abort();
            return new Response("");
        }),
    ).rejects.toThrow();
});
