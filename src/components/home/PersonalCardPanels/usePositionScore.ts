import { useAtomValue } from "jotai";
import { useEffect, useMemo, useState } from "react";
import { events, type Score } from "@/bindings";
import { enginesAtom } from "@/state/atoms";
import { positionFromFen } from "@/utils/chessops";
import { getBestMoves, killEngine, stopEngine } from "@/utils/engines";
import { pickTrainEngine } from "@/utils/train";

/** Keeps the puzzles' engine process apart from those of the game tabs. */
const TAB = "puzzles";
const SEARCH_MS = 3000;
/** Moves played in quick succession only search the last position. */
const DELAY_MS = 100;

/** The score of a finished position, which no engine has to look at. */
export function finalScore(fen: string): Score | null {
    const [pos] = positionFromFen(fen);
    if (!pos?.isEnd()) return null;
    const value: Score["value"] = pos.isCheckmate()
        ? { type: "mate", value: pos.turn === "white" ? -1 : 1 }
        : { type: "cp", value: 0 };
    return { value, wdl: null };
}

/** Closes the engine when the puzzles do. */
export function usePuzzleEngine() {
    const engines = useAtomValue(enginesAtom);
    const engine = useMemo(() => pickTrainEngine(engines), [engines]);
    useEffect(() => {
        if (!engine) return;
        return () => void killEngine(engine, TAB).catch(() => {});
    }, [engine]);
    return engine;
}

/**
 * The evaluation of the position on the board. `saved` is the one from the game's report
 * (undefined while it loads, null without one), which spares the search. Until the engine
 * has a new position, the last evaluation stays, so the bar does not empty after each move.
 */
export function usePositionScore(
    engine: ReturnType<typeof pickTrainEngine>,
    fen: string,
    saved: Score | null | undefined,
): Score | null {
    const [last, setLast] = useState<Score | null>(null);
    const known = useMemo(() => saved ?? finalScore(fen), [saved, fen]);
    const search = !known && saved !== undefined;

    useEffect(() => {
        if (known) setLast(known);
    }, [known]);
    useEffect(() => {
        if (!engine || !search) return;
        let active = true;
        const unlisten = events.bestMovesPayload.listen(({ payload }) => {
            if (
                !active ||
                payload.tab !== TAB ||
                payload.engine !== engine.id ||
                payload.fen !== fen
            )
                return;
            if (payload.bestLines.length) setLast(payload.bestLines[0].score);
        });
        const extraOptions = (engine.settings ?? [])
            .filter((s) => s.name !== "MultiPV")
            .map((s) => ({ name: s.name, value: s.value?.toString() ?? "" }))
            .concat({ name: "MultiPV", value: "1" });
        const timer = setTimeout(() => {
            getBestMoves(engine, TAB, { t: "Time", c: SEARCH_MS }, { fen, moves: [], extraOptions })
                .then((result) => {
                    if (active && result?.[1].length) setLast(result[1][0].score);
                })
                // Without an engine that works the bar keeps what the report says.
                .catch(() => {});
        }, DELAY_MS);
        return () => {
            active = false;
            clearTimeout(timer);
            void unlisten.then((stop) => stop());
            void stopEngine(engine, TAB).catch(() => {});
        };
    }, [engine, fen, search]);

    return known ?? last;
}
