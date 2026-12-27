import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { useAtom, useAtomValue } from "jotai";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import type { PlayerProfile } from "@/bindings";
import {
    ENGINE_ARROW_COLORS,
    ENGINE_ARROW_OPACITY,
    squareHighlightSvg,
    styledArrow,
} from "@/chessground/arrows";
import type { OpponentSettings } from "@/components/boards/OpponentForm";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { activeTabAtom, currentEvalOpenAtom } from "@/state/atoms";
import {
    explorerPreviewAtom,
    type Training,
    trainingAtom,
    trainingGradesAtom,
    trainingModeAtom,
} from "@/state/training";
import { positionKey } from "@/utils/accounts/trainingSummary";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import { getMainLine, getVariationLine } from "@/utils/chess";
import type { LocalEngine } from "@/utils/engines";
import { getNodeAtPath, type TreeNode } from "@/utils/treeReducer";
import { useAssistance } from "./useAssistance";
import { useHints } from "./useHints";
import { useTrainingGrades } from "./useTrainingGrades";
import { useTrainingReport } from "./useTrainingReport";

type Players = Training["players"];

/** A game to start: who plays, the moves already on the board and where it may go back to. */
export interface GameStart {
    players: Players;
    moves: string[];
    /** Moves before this one belong to the start and cannot be taken back. */
    firstPly: number;
    profile: PlayerProfile | null;
    /** For the headers, so a training game is never taken for a real one. */
    event?: string;
}

const turnOf = (fen: string) => (fen.split(" ")[1] === "b" ? "black" : "white");

/** Everything around a game against a profile: its aids, its controls and its review. */
export function useTraining({
    setup,
    engine,
    phase,
    exploring,
    me,
    opponent,
    play,
    takeBack,
    stop,
}: {
    setup: ProfileSetup;
    engine: LocalEngine | null;
    phase: "settingUp" | "playing" | "gameOver";
    /** The board is showing the openings of a profile. */
    exploring: boolean;
    /** The person, with the clock chosen for a simulation. */
    me: OpponentSettings;
    opponent: (player: string, rating: number | null) => OpponentSettings;
    /** Starts a game; false when it could not. */
    play: (game: GameStart) => Promise<boolean>;
    /** Takes back the last move of the person in the running game. */
    takeBack: () => Promise<boolean>;
    /** Leaves the running game without a result. */
    stop: () => Promise<void>;
}) {
    const { t } = useTranslation();
    const store = useContext(TreeStateContext)!;
    const tab = useAtomValue(activeTabAtom) ?? "";
    const mode = useAtomValue(trainingModeAtom);
    const grades = useAtomValue(trainingGradesAtom);
    const evalOpen = useAtomValue(currentEvalOpenAtom);
    const preview = useAtomValue(explorerPreviewAtom);
    const [saved, setTraining] = useAtom(trainingAtom);
    const training = phase === "settingUp" ? null : saved;
    const [failed, setFailed] = useState(false);

    const root = useStore(store, (s) => s.root);
    const position = useStore(store, (s) => s.position);
    const orientation = useStore(store, (s) => s.headers.orientation) || "white";
    const node = getNodeAtPath(root, position) ?? root;
    const parent = position.length ? getNodeAtPath(root, position.slice(0, -1)) : null;
    const own = training?.rivalWhite ? "black" : "white";
    const start = training?.start.length ?? 0;
    const moves = getMainLine(root);

    const playing = phase === "playing" && !!training;
    const aids = playing && training.mode === "assisted" && !training.hidden;
    const assistance = useAssistance(engine, tab, node.fen, aids || (exploring && evalOpen));
    useTrainingGrades(engine, start, aids && grades);
    const { report, analysing } = useTrainingReport(engine, phase === "gameOver" && !!training);

    // Only for the person's own move, never for what the opponent may answer.
    const canHint =
        aids && !node.children.length && turnOf(node.fen) === own && !!engine && !assistance.ended;
    const hints = useHints(
        node.fen,
        canHint ? assistance.line : null,
        orientation,
        node.halfMoves,
        canHint,
    );

    const firstOwn = start + ((turnOf(root.fen) === own) === (start % 2 === 0) ? 0 : 1);
    const canTakeBack =
        !!training &&
        training.mode === "assisted" &&
        phase !== "settingUp" &&
        moves.length > firstOwn;

    /** The last position, before the end of the game, in which the person chose a move. */
    function lastChoice() {
        const line: TreeNode[] = [root];
        while (line.at(-1)!.children[0]) line.push(line.at(-1)!.children[0]);
        for (let i = line.length - 2; i >= start; i--)
            if (turnOf(line[i].fen) === own) return { ply: i, fen: line[i].fen };
        return null;
    }

    async function launch(next: Training, moves = next.start) {
        setFailed(false);
        // Before the game starts, so the aids go on without a pause.
        setTraining(next);
        const started = await play({
            players: next.players,
            moves,
            firstPly: next.start.length,
            profile: next.profile,
            event: t(next.mode === "assisted" ? "Prep.Mode.Assisted" : "Prep.Mode.Simulation"),
        });
        if (!started) {
            setTraining(saved);
            setFailed(true);
        }
    }

    const fresh = { hidden: false, hints: 0, takebacks: 0, restarts: 0, helped: [] };

    /** Starts from the position explored on the board. */
    async function begin() {
        const { source, profile, memory, rivalWhite } = setup;
        if (!source || !profile || !memory) return;
        const timeControl = mode === "simulation" ? me.timeControl : undefined;
        const person = { ...me, timeControl };
        const rival = { ...opponent(source.player, profile.rating || null), timeControl };
        await launch({
            ...fresh,
            mode,
            kind: setup.preparing ? "scout" : "profile",
            player: source.player,
            site: source.site,
            rivalWhite,
            memory,
            profile,
            start: getVariationLine(root, position),
            players: rivalWhite ? { white: rival, black: person } : { white: person, black: rival },
            explored: { root, position },
        });
    }

    /** Practises a position of the finished game: always with the aids at hand. */
    async function playFrom(ply: number) {
        if (!training) return;
        const { white, black } = training.players;
        await launch({
            ...training,
            ...fresh,
            mode: "assisted",
            start: moves.slice(0, ply),
            players: {
                white: { ...white, timeControl: undefined },
                black: { ...black, timeControl: undefined },
            },
        });
    }

    async function undo() {
        if (!training || !canTakeBack) return;
        const choice = lastChoice();
        if (!choice) return;
        const counted = (t: Training): Training => ({
            ...t,
            takebacks: t.takebacks + 1,
            helped: [...new Set([...t.helped, positionKey(choice.fen)])],
        });
        // A finished game goes on as a new one, from the position before the last move.
        if (phase === "gameOver") await launch(counted(training), moves.slice(0, choice.ply));
        else if (await takeBack()) setTraining((prev) => prev && counted(prev));
    }

    const shapes: DrawShape[] = [];
    if (exploring && preview?.fen === node.fen) {
        const from = preview.uci.slice(0, 2) as Key;
        const to = preview.uci.slice(2, 4) as Key;
        for (const orig of [from, to])
            shapes.push({
                orig,
                below: true,
                customSvg: {
                    html: squareHighlightSvg(ENGINE_ARROW_COLORS[0], 0.3),
                    center: "orig",
                },
            });
        shapes.push(
            styledArrow(
                from,
                to,
                orientation,
                ENGINE_ARROW_COLORS[0],
                "primary",
                ENGINE_ARROW_OPACITY,
            ),
        );
    }
    if (aids) shapes.push(...hints.shapes);

    return {
        training,
        failed,
        node,
        parent,
        moves,
        report,
        analysing,
        hint: hints.hint,
        canHint,
        canTakeBack,
        marks: shapes,
        evaluation:
            training || exploring
                ? {
                      shown: exploring || aids || phase === "gameOver",
                      score:
                          phase === "gameOver"
                              ? report && !assistance.ended
                                  ? null
                                  : assistance.known
                              : assistance.score,
                  }
                : undefined,
        begin,
        playFrom,
        undo,
        ask() {
            if (!training || !canHint || hints.hint?.level === 3) return;
            hints.ask();
            setTraining(
                (prev) =>
                    prev && {
                        ...prev,
                        hints: prev.hints + 1,
                        helped: [...new Set([...prev.helped, positionKey(node.fen)])],
                    },
            );
        },
        closeHint: hints.close,
        restart: () =>
            training
                ? launch({
                      ...training,
                      ...fresh,
                      hidden: training.hidden,
                      restarts: training.restarts + 1,
                  })
                : undefined,
        /** The same line again, counted as a new training. */
        repeat: () => training && launch({ ...training, ...fresh }),
        playAgain: () => training && launch({ ...training, ...fresh, start: [] }),
        toggleAids: () => setTraining((prev) => prev && { ...prev, hidden: !prev.hidden }),
        end: stop,
        /** The lines explored before the game, to show again. */
        explored: training?.explored ?? null,
    };
}
