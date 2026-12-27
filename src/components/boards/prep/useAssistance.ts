import { useEffect, useMemo, useState } from "react";
import { type BestMoves, events, type Score } from "@/bindings";
import { finalScore } from "@/components/home/PersonalCardPanels/usePositionScore";
import { getBestMoves, killEngine, type LocalEngine, stopEngine } from "@/utils/engines";

const SEARCH_MS = 4000;
/** Moves played in quick succession only search the last position. */
const DELAY_MS = 80;
/** Depth from which the first choice is steady enough for a hint. */
const HINT_DEPTH = 14;
const KEPT = 600;

interface Known {
    line: BestMoves;
    /** The search ran to its end: there is nothing to look for again. */
    done: boolean;
}
/** Evaluations of this session, by engine and position, so going back is immediate. */
const known = new Map<string, Known>();

function remember(key: string, line: BestMoves, done: boolean) {
    const before = known.get(key);
    // A new search starts from a low depth.
    if (before && !done && before.line.depth > line.depth) return;
    known.delete(key);
    known.set(key, { line, done });
    if (known.size > KEPT) known.delete(known.keys().next().value!);
}

/**
 * The objective evaluation of the position on the board. It runs in a process of its own,
 * apart from the one that plays as the opponent, and closes with the screen.
 */
export function useAssistance(
    engine: LocalEngine | null,
    tab: string,
    fen: string,
    enabled: boolean,
) {
    // Starts with the tab's id, so that closing the tab closes this process too.
    const session = tab + "-assist";
    const key = engine ? engine.id + "|" + fen : "";
    const [live, setLive] = useState<{ key: string; entry: Known } | null>(null);
    const earlier = useMemo(() => known.get(key), [key]);
    const [last, setLast] = useState<Score | null>(null);
    const ended = useMemo(() => finalScore(fen), [fen]);

    useEffect(() => {
        if (!engine || !enabled) return;
        return () => void killEngine(engine, session).catch(() => {});
    }, [engine, session, enabled]);

    useEffect(() => {
        if (!engine || !enabled || ended) return;
        const before = known.get(key);
        if (before) setLast(before.line.score);
        if (before?.done) return;
        let active = true;
        const started = Date.now();
        const show = (lines: BestMoves[], progress: number) => {
            if (!active || !lines.length) return;
            // A search that was stopped also reports 100%.
            const done = progress >= 100 && Date.now() - started >= SEARCH_MS * 0.8;
            remember(key, lines[0], done);
            const entry = known.get(key)!;
            setLast(entry.line.score);
            setLive({ key, entry });
        };
        const unlisten = events.bestMovesPayload.listen(({ payload }) => {
            if (payload.tab === session && payload.engine === engine.id && payload.fen === fen)
                show(payload.bestLines, payload.progress);
        });
        const extraOptions = [
            { name: "Threads", value: "2" },
            { name: "Hash", value: "64" },
            { name: "MultiPV", value: "1" },
        ];
        const timer = setTimeout(() => {
            getBestMoves(
                engine,
                session,
                { t: "Time", c: SEARCH_MS },
                { fen, moves: [], extraOptions },
            )
                .then((result) => result && show(result[1], result[0]))
                // Without an engine that works there is no evaluation, and the game goes on.
                .catch(() => {});
        }, DELAY_MS);
        return () => {
            active = false;
            clearTimeout(timer);
            void unlisten.then((stop) => stop());
            void stopEngine(engine, session).catch(() => {});
        };
    }, [engine, session, fen, key, enabled, ended]);

    const here = live?.key === key ? live.entry : earlier;
    return {
        // Until the engine has the new position the last evaluation stays, so the bar does
        // not empty after each move.
        score: ended ?? here?.line.score ?? last,
        /** Only an evaluation of this very position. */
        known: ended ?? here?.line.score ?? null,
        /** The game is over on the board. */
        ended: !!ended,
        /** The engine's line, once it is steady enough to base a hint on. */
        line: here && (here.done || here.line.depth >= HINT_DEPTH) ? here.line : null,
    };
}
