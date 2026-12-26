import { describe, expect, test } from "vitest";
import {
    accountOwner,
    finalPosition,
    moveCount,
    parseTimeControl,
    resultFor,
    scoreOf,
} from "@/utils/gameDisplay";

describe("game card helpers", () => {
    test("time controls and speeds", () => {
        expect(parseTimeControl("180+2")).toEqual({ label: "3 + 2", speed: "blitz" });
        expect(parseTimeControl("60")).toEqual({ label: "1 min", speed: "bullet" });
        expect(parseTimeControl("600")).toEqual({ label: "10 min", speed: "rapid" });
        expect(parseTimeControl("1800+20")).toEqual({ label: "30 + 20", speed: "classical" });
        expect(parseTimeControl("1/86400")).toEqual({ label: "1 day", days: 1, speed: "daily" });
        expect(parseTimeControl("90+1")).toEqual({ label: "1.5 + 1", speed: "bullet" });
        expect(parseTimeControl("-")).toBeNull();
        expect(parseTimeControl(undefined)).toBeNull();
    });

    test("score and result from the account owner's side", () => {
        expect(scoreOf("1-0")).toEqual({ white: "1", black: "0" });
        expect(scoreOf("1/2-1/2")).toEqual({ white: "½", black: "½" });
        expect(scoreOf("*")).toBeNull();
        const g = { white: "Luk7otemido", black: "sanchai1233", result: "0-1" as const };
        expect(resultFor(g, "luk7otemido")).toBe("loss");
        expect(resultFor(g, "sanchai1233")).toBe("win");
        expect(resultFor({ ...g, result: "1/2-1/2" }, "luk7otemido")).toBe("draw");
        expect(resultFor(g, "someone")).toBeNull();
        expect(resultFor(g, null)).toBeNull();
    });

    test("moves and account owner", () => {
        expect(moveCount(100)).toBe(50);
        expect(moveCount(21)).toBe(11);
        expect(moveCount(null)).toBeNull();
        expect(accountOwner("C:\\x\\db\\luk7otemido_chesscom.duckdb")).toBe("luk7otemido");
        expect(accountOwner("/db/someone_lichess.duckdb")).toBe("someone");
        expect(accountOwner("Lumbra's Gigabase.duckdb")).toBeNull();
    });

    test("final position and visible endings", () => {
        const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
        const mate = finalPosition({ fen: start, moves: "1. f3 e5 2. g4 Qh4# 0-1" });
        expect(mate?.ending).toBe("Checkmate");
        expect(mate?.fen.startsWith("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w")).toBe(
            true,
        );
        const open = finalPosition({ fen: start, moves: "1. e4 {comment} (1. d4) e5 *" });
        expect(open?.ending).toBeNull();
        expect(open?.fen.startsWith("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w")).toBe(
            true,
        );
    });
});
