import { makeSquare, parseUci, type Role } from "chessops";
import { attacks } from "chessops/attacks";
import { normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import type { TFunction } from "i18next";
import { positionFromFen } from "@/utils/chessops";
import { winPercent } from "@/utils/classification/classify";
import { CLASSIFICATION_CONFIG as cfg } from "@/utils/classification/config";
import type { ClassifiedMove } from "@/utils/classification/types";
import { missedTactic, type Tactic } from "./tactics";
import type { GameReport } from "./format";

function pieceName(t: TFunction, role: Role) {
    switch (role) {
        case "pawn":
            return t("Coach.Pawn");
        case "knight":
            return t("Coach.Knight");
        case "bishop":
            return t("Coach.Bishop");
        case "rook":
            return t("Coach.Rook");
        case "queen":
            return t("Coach.Queen");
        case "king":
            return t("Coach.King");
    }
}

// Describe what the move actually does. An attacked piece may be defended,
// so a double attack alone never implies a material win.
function inspect(fen: string, uci: string | undefined, t: TFunction) {
    if (!uci) return null;
    const [pos] = positionFromFen(fen);
    const raw = parseUci(uci);
    if (!pos || !raw) return null;
    const move = normalizeMove(pos, raw);
    if (!("from" in move) || !pos.isLegal(move)) return null;
    const role = pos.board.get(move.from)?.role;
    const victim = pos.board.get(move.to);
    const castle = role === "king" && victim?.color === pos.turn;
    const capture = castle
        ? undefined
        : (victim?.role ?? (role === "pawn" && move.to === pos.epSquare ? "pawn" : undefined));
    const only =
        [...pos.allDests().values()].reduce((sum, dests) => sum + dests.size(), 0) === 1 &&
        !move.promotion;
    const checked = pos.isCheck();
    pos.play(move);
    const piece = pos.board.get(move.to);
    const targets =
        !castle && piece
            ? [
                  ...attacks(piece, move.to, pos.board.occupied)
                      .intersect(pos.board[pos.turn])
                      .diff(pos.board.pawn),
              ]
            : [];
    const targetNames =
        targets.length < 2
            ? []
            : targets.slice(0, 2).map((sq) =>
                  t("Coach.Target", {
                      piece: pieceName(t, pos.board.get(sq)!.role),
                      square: makeSquare(sq),
                  }),
              );
    return {
        only,
        checked,
        castle,
        role,
        square: makeSquare(move.to),
        develops:
            (role === "knight" || role === "bishop") &&
            (pos.turn === "black"
                ? move.from < 8 && move.to >= 8
                : move.from >= 56 && move.to < 56),
        fen: makeFen(pos.toSetup()),
        promotion: move.promotion,
        capture,
        check: pos.isCheck(),
        mate: pos.isCheckmate(),
        stalemate: pos.isStalemate(),
        insufficient: pos.isInsufficientMaterial(),
        fork: targets.length >= 2 ? { first: targetNames[0], second: targetNames[1] } : null,
    };
}

// Verify all three captures on the same square before explaining an exchange.
function exchange(fen: string, line: string[], t: TFunction) {
    const first = inspect(fen, line[0], t);
    if (!first?.capture) return null;
    const second = inspect(first.fen, line[1], t);
    if (!second?.capture || second.square !== first.square) return null;
    const third = inspect(second.fen, line[2], t);
    if (!third?.capture || third.square !== first.square) return null;
    return t("Coach.Exchange", {
        given: pieceName(t, second.capture),
        first: pieceName(t, first.capture),
        last: pieceName(t, third.capture),
        square: first.square,
    });
}

/** What the engine's first move does, or null when it has no single concrete effect. */
export function describeBest(fen: string, line: string[], ply: number, t: TFunction) {
    const move = inspect(fen, line[0], t);
    if (!move) return null;
    if (move.mate) return t("Coach.Checkmate");
    if (move.promotion) return t("Coach.Promotion", { square: move.square });
    if (move.castle) return t("Coach.Castle");
    if (move.fork) return t("Coach.Double", move.fork);
    if (move.capture)
        return (
            exchange(fen, line, t) ??
            t("Coach.Capture", { piece: pieceName(t, move.capture), square: move.square })
        );
    if (move.checked) return t("Coach.Escape");
    if (move.check) return t("Coach.Check");
    if (move.develops && ply <= 20)
        return t("Coach.Develop", { piece: pieceName(t, move.role!), square: move.square });
    return null;
}

export function describeTactic(tactic: Tactic, best: string, t: TFunction) {
    const [first, second] = tactic.targets.map(({ role, square }) =>
        t("Coach.Target", { piece: pieceName(t, role), square }),
    );
    if (tactic.kind === "fork") return t("Coach.MissedDouble", { best, first, second });
    return tactic.targets[1].role === "king"
        ? t("Coach.AbsolutePin", { best, first, second })
        : t("Coach.RelativePin", { best, first, second });
}

export function moveLabel(move: ClassifiedMove, san = move.san) {
    const number = Number(move.fenBefore.split(" ")[5]) || Math.ceil(move.halfMoves / 2);
    return `${number}${move.color === "white" ? "." : "..."} ${san}`;
}

// Derived on demand from the two adjacent searches in the report. No new search
// or persisted text, so a language change also updates historical reports.
export function explainMove(
    report: GameReport,
    move: ClassifiedMove,
    t: TFunction,
    opening?: string,
    tactic = missedTactic(move),
) {
    const [first, second] = report.analysis[move.ply - 1]?.best ?? [];
    const reply = report.analysis[move.ply]?.best[0];
    const category = move.classification;
    const played = inspect(move.fenBefore, move.uci, t);
    if (!played) return t("Coach.Unavailable");
    if (played.mate) return t("Coach.Checkmate");
    if (played.stalemate) return t("Coach.Stalemate");
    if (played.insufficient) return t("Coach.Insufficient");
    if (!category || !first) return t("Coach.Unavailable");
    const best = move.bestSan;
    const answer = reply?.sanMoves[0];
    const alt = second?.sanMoves[0];
    const before = first.score.value;
    const after = move.scoreAfter;
    const sign = move.color === "white" ? 1 : -1;
    const losingMate = after?.type === "mate" && after.value * sign < 0;
    const winningMate = after?.type === "mate" && after.value * sign > 0;
    const hadMate = before.type === "mate" && before.value * sign > 0;
    if (played.only) return t("Coach.Only");
    if (category === "book")
        return opening
            ? t("Coach.Opening", { opening, interpolation: { escapeValue: false } })
            : t("Coach.Book");
    if (category === "brilliant")
        return winningMate
            ? t("Coach.SacrificeMate", { distance: Math.abs(after.value) })
            : t("Coach.Sacrifice");
    if (category === "great" && second && alt) {
        const trade =
            played.capture && first.sanMoves[0] === move.san
                ? exchange(move.fenBefore, first.uciMoves, t)
                : null;
        if (trade) return t("Coach.GreatTrade", { trade, alt });
        const other = winPercent(second.score.value, move.color);
        if (second.score.value.type === "mate" && other === 0) return t("Coach.AvoidMate", { alt });
        if (other <= cfg.losingAt) return t("Coach.Save", { alt });
        return t("Coach.OnlyAdvantage", { alt });
    }
    if (winningMate) {
        if (hadMate && Math.abs(after.value) >= Math.abs(before.value) && best && best !== move.san)
            return t("Coach.FasterMate", { best });
        return t("Coach.Mate", { distance: Math.abs(after.value) });
    }
    if (losingMate && answer) {
        if (before.type === "mate" && before.value * sign < 0)
            return t("Coach.AlreadyMated", { answer });
        return t("Coach.AllowsMate", { answer, distance: Math.abs(after.value) });
    }
    if (hadMate && best && best !== move.san)
        return t("Coach.MissedMate", { best, distance: Math.abs(before.value) });
    if (category === "best") {
        if (played.promotion) return t("Coach.Promotion", { square: played.square });
        if (played.castle) return t("Coach.Castle");
        if (played.fork) return t("Coach.Double", played.fork);
        if (played.capture && first.sanMoves[0] === move.san) {
            const trade = exchange(move.fenBefore, first.uciMoves, t);
            if (trade) return trade;
        }
        if (played.capture)
            return t("Coach.Capture", {
                piece: pieceName(t, played.capture),
                square: played.square,
            });
        if (played.checked) return t("Coach.Escape");
        if (played.check) return t("Coach.Check");
        if (played.develops && move.ply <= 20)
            return t("Coach.Develop", { piece: pieceName(t, played.role!), square: played.square });
        if (
            second &&
            alt &&
            Math.abs(winPercent(second.score.value, move.color) - (move.winBefore ?? 0)) < 0.5 &&
            before.type === "cp" &&
            second.score.value.type === "cp" &&
            Math.abs(second.score.value.value - before.value) <= 10
        )
            return t("Coach.Tied", { alt });
        if (answer && reply?.sanMoves[1])
            return t("Coach.Plan", { answer, follow: reply.sanMoves[1] });
        if ((move.winAfter ?? 50) >= cfg.winningAt) return t("Coach.Advantage");
        if ((move.winAfter ?? 50) <= cfg.losingAt) return t("Coach.Resist");
        if (answer) return t("Coach.BestReply", { answer });
        return t("Coach.Best");
    }
    if (!best) return t("Coach.Unavailable");
    const [, counter, follow] = first.sanMoves;
    const plan = counter && follow ? { best, counter, follow } : null;
    if (category === "excellent") {
        if (
            before.type === "cp" &&
            after?.type === "cp" &&
            Math.abs(before.value - after.value) <= 10 &&
            (move.loss ?? Infinity) < 0.5
        )
            return t("Coach.Equivalent", { best });
        if (plan) return t("Coach.ExcellentPlan", plan);
        return t("Coach.Excellent", { best });
    }
    if (category === "good") return plan ? t("Coach.GoodPlan", plan) : t("Coach.Good", { best });
    if (tactic?.kind === "pin") return describeTactic(tactic, best, t);
    const preferred = inspect(move.fenBefore, move.bestUci ?? undefined, t);
    if (category === "miss") {
        if (preferred?.fork) {
            if (plan) return t("Coach.ForkPlan", { ...plan, ...preferred.fork });
            return t("Coach.MissedDouble", { best, ...preferred.fork });
        }
        if (preferred?.capture)
            return t("Coach.MissedCapture", {
                best,
                piece: pieceName(t, preferred.capture),
                square: preferred.square,
            });
        if (preferred?.check) return t("Coach.MissedCheck", { best });
        if (plan) return t("Coach.MissPlan", plan);
        return t("Coach.Miss", { best });
    }
    const response = inspect(move.fenAfter, reply?.uciMoves[0], t);
    if (answer && response?.fork)
        return t("Coach.AllowsDouble", { answer, ...response.fork, best });
    if (answer && response?.capture)
        return t("Coach.AllowsCapture", {
            answer,
            piece: pieceName(t, response.capture),
            square: response.square,
            best,
        });
    if (answer && response?.check) return t("Coach.AllowsCheck", { answer, best });
    if ((move.winBefore ?? 0) >= cfg.winningAt && (move.winAfter ?? 100) <= cfg.losingAt)
        return t("Coach.Reversal", { best });
    if (preferred?.fork) return t("Coach.MissedDouble", { best, ...preferred.fork });
    if (preferred?.castle) return t("Coach.PreferCastle", { best });
    if (plan) return t("Coach.Improve", plan);
    if (category === "inaccuracy") return t("Coach.Inaccuracy", { best });
    if (category === "mistake") return t("Coach.Mistake", { best });
    return t("Coach.Blunder", { best });
}
