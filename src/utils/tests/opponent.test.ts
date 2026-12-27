import { test, expect, vi } from "vitest";
import { parseOpponent, loadOpponent, trainingLine, repertoire } from "@/utils/accounts/opponent";
import { accountGames } from "@/utils/accounts/stats";
import { INITIAL_FEN } from "chessops/fen";
const pgn = `[Event "Live"]
[White "Alice"]
[Black "Bob"]
[BlackElo "1350"]
[TimeControl "300"]
[Date "2026.03.01"]
[Result "0-1"]

1. e4 {[%clk 0:04:58]} c5 {[%clk 0:04:55]} 2. Nf3 d6 0-1`;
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
test("responses are conditional on the selected line and color, draws score half", () => {
    const data = parseOpponent(
        "Lichess",
        "Bob",
        [
            pgn,
            pgn.replace("e4", "d4"),
            pgn.replaceAll("0-1", "1/2-1/2").replace("03.01", "03.02"),
        ].join("\n\n"),
    );
    const games = accountGames([data]);
    expect(repertoire(games, data, false, ["e4"])).toEqual({
        total: 2,
        choices: [{ san: "c5", count: 2, points: 1.5 }],
    });
    expect(repertoire(games, data, true, []).total).toBe(0);
    expect(trainingLine(["e4", "c5", "Nf3"], false)).toEqual({
        moves: ["e2e4", "c7c5", "g1f3"],
        opponentWhite: false,
    });
    expect(trainingLine(["e4", "e4"], true)).toBeNull();
    expect(trainingLine(["f3", "e5", "g4", "Qh4#"], true)).toBeNull();
});
test("requests are explicit, validate the username and report rate limits", async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 429 }));
    const run = (name: string) =>
        loadOpponent("Lichess", name, new AbortController().signal, request);
    await expect(run("../bad")).rejects.toMatchObject({ reason: "invalid" });
    expect(request).not.toHaveBeenCalled();
    await expect(run("Bob")).rejects.toMatchObject({ reason: "rate" });
});
test("only requests Chess.com monthly archives from the selected player's trusted endpoint", async () => {
    const urls: string[] = [];
    const data = await loadOpponent(
        "Chess.com",
        "Bob",
        new AbortController().signal,
        async (url) => {
            urls.push(String(url));
            return Response.json(
                urls.length === 1
                    ? { archives: ["https://other.example/2026/03"] }
                    : { games: [{ rules: "chess", pgn }] },
            );
        },
    );
    expect(urls[1]).toBe("https://api.chess.com/pub/player/bob/games/2026/03");
    expect(data.games).toHaveLength(1);
});
