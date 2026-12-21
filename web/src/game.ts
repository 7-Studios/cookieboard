import { Chess, type Move, makeSquare, makeUci, parseUci } from "chessops";
import { normalizeMove } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { parsePgn, startingPosition } from "chessops/pgn";
import { makeSan, parseSan } from "chessops/san";
import type { Key } from "@lichess-org/chessground/types";
import type { RecordedOutcome } from "../../src/utils/gameOutcome";

export interface Node {
    fen: string;
    san?: string;
    uci?: string;
    last?: Key[];
    label?: string;
}

export function position(fen: string) {
    return parseFen(fen)
        .chain((setup) => Chess.fromSetup(setup))
        .unwrap(
            (value) => value,
            () => {
                throw new Error(
                    "Posição inválida. Confira os reis, a vez de jogar e as casas dos peões.",
                );
            },
        );
}

export function fenOf(pos: Chess) {
    return makeFen(pos.toSetup());
}

export function play(pos: Chess, move: Move): Node {
    const legal = normalizeMove(pos, move);
    if (!pos.isLegal(legal)) throw new Error("Lance ilegal nesta posição.");
    const san = makeSan(pos, legal);
    const label = pos.fullmoves + (pos.turn === "white" ? "." : "…");
    const next = pos.clone();
    next.play(legal);
    const last = moveSquares(pos, legal);
    const uci = san.startsWith("O-O") ? last.join("") : makeUci(legal);
    return { fen: fenOf(next), san, uci, last, label };
}

export function moveSquares(pos: Chess, move: Move): Key[] {
    if (!("from" in move)) return [];
    const san = makeSan(pos, move);
    const from = makeSquare(move.from);
    if (san.startsWith("O-O"))
        return [from, (san.startsWith("O-O-O") ? "c" + from[1] : "g" + from[1]) as Key];
    return [from, makeSquare(move.to)];
}

export function variation(fen: string, line: string[]) {
    const pos = position(fen);
    const san: string[] = [];
    for (const uci of line) {
        const move = parseUci(uci);
        if (!move || !pos.isLegal(move)) break;
        san.push(makeSan(pos, move));
        pos.play(move);
    }
    return san;
}

export function importGame(text: string): {
    nodes: Node[];
    recorded: RecordedOutcome;
    players: { white?: string; black?: string };
} {
    const [game] = parsePgn(text);
    if (!game) throw new Error("O arquivo não contém uma partida PGN.");
    const start = startingPosition(game.headers).unwrap();
    if (start.rules !== "chess") throw new Error("A análise web aceita xadrez padrão.");
    let pos = position(fenOf(start as Chess));
    const nodes: Node[] = [{ fen: fenOf(pos) }];
    for (const node of game.moves.mainline()) {
        const move = parseSan(pos, node.san);
        if (!move) throw new Error("O PGN contém um lance ilegal: " + node.san);
        const entry = play(pos, move);
        nodes.push(entry);
        pos = position(entry.fen);
    }
    if (nodes.length === 1 && !game.headers.has("FEN"))
        throw new Error("Nenhum lance encontrado no PGN.");
    return {
        nodes,
        players: { white: game.headers.get("White"), black: game.headers.get("Black") },
        recorded: {
            result: game.headers.get("Result"),
            termination: game.headers.get("Termination"),
        },
    };
}
