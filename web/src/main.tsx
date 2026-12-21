import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Key } from "@lichess-org/chessground/types";
import "../../src/styles/chessgroundBaseOverride.css";
import "../../src/styles/chessgroundColorsOverride.css";
import {
  DRAWING_BRUSHES,
  ENGINE_ARROW_COLORS,
  ENGINE_ARROW_OPACITY,
  styledArrow,
  stylizeShapes,
} from "../../src/chessground/arrows";
import { sound } from "./sounds";
import {
  COLORS,
  ROLES,
  type Color,
  type NormalMove,
  type Piece,
  parseSquare,
  parseUci,
  squareRank,
} from "chessops";
import { chessgroundDests } from "chessops/compat";
import { EMPTY_FEN, INITIAL_FEN, parseFen } from "chessops/fen";
import {
  Camera,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  FileInput,
  ArrowDownUp,
  Volume2,
  VolumeX,
  Play,
  Pause,
  SearchCheck,
  ScanLine,
  Settings2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GameOutcomeBadges } from "../../src/components/boards/GameOutcomeBadges";
import {
  gameOutcomeBadges,
  type OutcomeBadge,
  type RecordedOutcome,
} from "../../src/utils/gameOutcome";
import {
  changeTurn,
  imagePosition,
  putPiece,
  rotateImagePosition,
} from "../../src/utils/positionEditor";
import { CookieBoardLogo } from "../../src/components/CookieBoardLogo";
import PhotoImport from "./PhotoImport";
import { type Node, fenOf, importGame, moveSquares, play, position, variation } from "./game";
import { useEngine } from "./useEngine";
import "./styles.css";

const roles = {
  pawn: "Peão",
  knight: "Cavalo",
  bishop: "Bispo",
  rook: "Torre",
  queen: "Dama",
  king: "Rei",
};

type ImportMode = "fen" | "pgn" | "photo";

const outcomeLabels = {
  winner: "Vitória",
  checkmate: "Xeque-mate",
  resignation: "Desistência",
  timeout: "Tempo esgotado",
  loss: "Derrota",
  draw: "Empate",
};

function describeOutcome({ color, kind }: OutcomeBadge) {
  return `${color === "white" ? "Brancas" : "Pretas"} · ${outcomeLabels[kind]}`;
}

function App() {
  const [nodes, setNodes] = useState<Node[]>([{ fen: INITIAL_FEN }]);
  const [players, setPlayers] = useState<Partial<Record<Color, string>>>({});
  const [recorded, setRecorded] = useState<RecordedOutcome>();
  const [index, setIndex] = useState(0);
  const [orientation, setOrientation] = useState<Color>("white");
  const [draft, setDraft] = useState<string | null>(null);
  const [brush, setBrush] = useState<Piece | null>(null);
  const [promotion, setPromotion] = useState<NormalMove | null>(null);
  const [audible, setAudible] = useState(true);
  const [live, setLive] = useState(true);
  const [time, setTime] = useState(1000);
  const [mode, setMode] = useState<ImportMode | null>(null);
  const [text, setText] = useState("");
  const [importError, setImportError] = useState("");
  const [editError, setEditError] = useState("");
  const [copied, setCopied] = useState(false);
  const marks = useRef(new Map<string, string>());
  const movesRef = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const node = nodes[index];
  const pos = useMemo(() => position(node.fen), [node.fen]);
  const root = nodes[0];
  const line = nodes
    .slice(1, index + 1)
    .map((entry) => entry.uci)
    .join(" ");
  const command = `position fen ${root.fen}${line ? " moves " + line : ""}`;
  const finished =
    pos.isEnd() || (index === nodes.length - 1 && !!recorded?.result && recorded.result !== "*");
  const request = useMemo(
    () => (live && !draft && !finished ? { command, key: command + "|" + time, time } : null),
    [command, draft, live, finished, time],
  );
  const { result, error: engineError } = useEngine(request);
  const best = result ? parseUci(result.pv[0]) : undefined;
  const arrow = best && pos.isLegal(best) ? moveSquares(pos, best) : [];
  const evaluation = result && (pos.turn === "white" ? result.value : -result.value);
  const playingTurn = draft ? parseFen(draft).unwrap().turn : pos.turn;
  const outcomes = draft
    ? []
    : gameOutcomeBadges(pos, index === nodes.length - 1 ? recorded : undefined);

  const score =
    evaluation == null
      ? "—"
      : result?.mate
        ? (evaluation < 0 ? "−" : "+") + "M" + Math.abs(evaluation)
        : (evaluation > 0 ? "+" : "") + (evaluation / 100).toFixed(2);
  const whiteShare = pos.isCheckmate()
    ? pos.turn === "white"
      ? 0
      : 100
    : evaluation == null
      ? 50
      : result?.mate
        ? evaluation > 0
          ? 100
          : 0
        : 100 / (1 + Math.exp(-evaluation * 0.00368));
  function go(next: number) {
    if (next === index || draft) return;
    setPromotion(null);
    if (audible)
      sound(
        nodes[Math.max(index, next)].san ?? "",
        next === nodes.length - 1 && !!recorded?.result && recorded.result !== "*",
      );
    setIndex(next);
  }

  function load(
    next: Node[],
    result?: RecordedOutcome,
    names: Partial<Record<Color, string>> = {},
  ) {
    setPlayers(names);
    setNodes(next);
    setRecorded(result);
    setIndex(0);
    setDraft(null);
    setPromotion(null);
    setMode(null);
  }

  const insert = useCallback(
    (move: NormalMove) => {
      const entry = play(pos, move);
      if (nodes[index + 1]?.uci !== entry.uci) {
        setNodes([...nodes.slice(0, index + 1), entry]);
        setRecorded(undefined);
      }
      if (audible)
        sound(
          entry.san!,
          entry.san!.endsWith("#") ||
            (index + 1 === nodes.length - 1 &&
              nodes[index + 1]?.uci === entry.uci &&
              !!recorded?.result &&
              recorded.result !== "*"),
        );
      setIndex(index + 1);
      setPromotion(null);
    },
    [index, nodes, pos, audible, recorded],
  );

  useEffect(() => {
    const list = movesRef.current;
    const selected = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list) return;
    if (!selected) list.scrollTop = 0;
    else if (
      selected.offsetTop < list.scrollTop ||
      selected.offsetTop + selected.offsetHeight > list.scrollTop + list.clientHeight
    )
      list.scrollTop = selected.offsetTop - list.clientHeight / 2;
  }, [index, draft]);

  useEffect(() => {
    if (!container.current) return;
    const activeMarks = marks.current;
    const ground = Chessground(container.current, {
      blockTouchScroll: true,
      addDimensionsCssVarsTo: container.current,
      drawable: {
        enabled: true,
        brushes: DRAWING_BRUSHES,
        defaultSnapToValidMove: false,
        onChange(shapes) {
          // A custom SVG must omit brush, otherwise Chessground also paints its default arrow.
          const latest = shapes.at(-1);
          if (!latest) activeMarks.clear();
          if (!latest?.brush) return;
          const key = latest.orig + (latest.dest ?? "");
          const rest = shapes.slice(0, -1);
          if (activeMarks.get(key) === latest.brush) {
            activeMarks.delete(key);
            ground.setShapes(rest);
          } else {
            activeMarks.set(key, latest.brush);
            ground.setShapes([...rest, ...stylizeShapes([latest], ground.state.orientation)]);
          }
        },
      },
      premovable: { enabled: false },
    });
    api.current = ground;
    return () => {
      ground.destroy();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    const ground = api.current;
    if (!ground) return;
    ground.set({
      fen: draft ?? node.fen,
      orientation,
      turnColor: playingTurn,
      drawable: { enabled: !draft && !promotion },
      check: !draft && pos.isCheck(),
      lastMove: draft ? undefined : node.last,
      autoCastle: !draft,
      highlight: { lastMove: !draft, check: !draft },
      draggable: { enabled: !draft && !promotion },
      selectable: { enabled: !draft && !promotion },
      movable: {
        free: false,
        color: draft || promotion ? undefined : pos.turn,
        dests: chessgroundDests(pos),
        events: {
          after(from: Key, to: Key) {
            const f = parseSquare(from)!;
            const t = parseSquare(to)!;
            const move = { from: f, to: t };
            if (pos.board.getRole(f) === "pawn" && (squareRank(t) === 0 || squareRank(t) === 7)) {
              ground.set({ fen: node.fen });
              setPromotion(move);
            } else insert(move);
          },
        },
      },
      events: {
        select(square) {
          if (draft) {
            setEditError("");
            setDraft(putPiece(draft, parseSquare(square)!, brush));
          }
        },
      },
    });
  }, [brush, draft, insert, node.fen, node.last, orientation, playingTurn, pos, promotion]);

  useEffect(() => {
    marks.current.clear();
    api.current?.setShapes([]);
  }, [node.fen, orientation, draft]);
  const [arrowFrom, arrowTo] = arrow;
  useEffect(() => {
    api.current?.setAutoShapes(
      arrowFrom && arrowTo && !draft
        ? [
            styledArrow(
              arrowFrom,
              arrowTo,
              orientation,
              ENGINE_ARROW_COLORS[0],
              "primary",
              ENGINE_ARROW_OPACITY,
            ),
          ]
        : [],
    );
  }, [arrowFrom, arrowTo, draft, orientation]);

  useEffect(() => {
    if (!mode || !dialog.current) return;
    const modal = dialog.current;
    if (!modal.open) modal.showModal();
  }, [mode]);

  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (
        mode ||
        draft ||
        promotion ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement
      )
        return;
      if (event.key === "ArrowLeft") go(Math.max(0, index - 1));
      if (event.key === "ArrowRight") go(Math.min(nodes.length - 1, index + 1));
    }
    document.addEventListener("keydown", navigate);
    return () => document.removeEventListener("keydown", navigate);
  });

  function openImport(kind: ImportMode) {
    setText(kind === "fen" ? (draft ?? node.fen) : "");
    setImportError("");
    setMode(kind);
  }

  function applyImport() {
    try {
      if (mode === "pgn") {
        const game = importGame(text);
        load(game.nodes, game.recorded, game.players);
      } else load([{ fen: fenOf(position(text.trim())) }]);
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "Não foi possível importar.");
    }
  }

  function applyDraft() {
    if (draft === null) return;
    try {
      load([{ fen: fenOf(position(draft)) }]);
    } catch (cause) {
      setEditError((cause as Error).message);
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <CookieBoardLogo size={36} />
          <span>CookieBoard</span>
        </div>
        <div className="actions">
          <button
            className="quiet"
            aria-label={audible ? "Silenciar" : "Ativar som"}
            title={audible ? "Silenciar" : "Ativar som"}
            onClick={() => setAudible(!audible)}
          >
            {audible ? <Volume2 size={19} /> : <VolumeX size={19} />}
          </button>
          <button className="primary" onClick={() => openImport("photo")}>
            <Camera size={18} /> Foto<span> do tabuleiro</span>
          </button>
        </div>
      </header>
      <main className="workspace">
        <section className="board-column" aria-label="Tabuleiro de análise">
          <div className="board-toolbar">
            <span className="turn">
              {outcomes.length ? (
                outcomes.map(describeOutcome).join(" · ")
              ) : (
                <>
                  <span className={`turn-dot ${playingTurn}`} />{" "}
                  {playingTurn === "white" ? "Brancas" : "Pretas"} a jogar
                </>
              )}
            </span>
            <button
              className="quiet"
              onClick={() => setOrientation((value) => (value === "white" ? "black" : "white"))}
            >
              <ArrowDownUp size={16} /> Virar
            </button>
          </div>
          <div className="board-row">
            {!draft && (
              <div
                className={"evalbar " + orientation + (whiteShare < 50 ? " losing" : "")}
                aria-label={"Avaliação " + score}
              >
                <div style={{ height: whiteShare + "%" }} />
                <b>
                  {pos.isCheckmate()
                    ? "#"
                    : score
                        .replace(/^[+−-]/, "")
                        .replace(/0$/, "")
                        .replace(/\.$/, "")}
                </b>
              </div>
            )}
            <div className="board-frame">
              <div className="board" ref={container} />
              <GameOutcomeBadges
                badges={outcomes}
                orientation={orientation}
                describe={describeOutcome}
                positionKey={node.fen}
              />
              {promotion && (
                <div className="promotion">
                  <strong>Promover peão</strong>
                  <div className="actions">
                    {(["queen", "rook", "bishop", "knight"] as const).map((role) => (
                      <button key={role} onClick={() => insert({ ...promotion, promotion: role })}>
                        <span
                          className={"token " + role + " " + playingTurn}
                          aria-label={roles[role]}
                        />
                      </button>
                    ))}
                    <button onClick={() => setPromotion(null)}>Cancelar</button>
                  </div>
                </div>
              )}
            </div>
          </div>
          {!draft && (
            <nav className="board-nav" aria-label="Navegação dos lances">
              <button
                aria-label="Posição inicial"
                disabled={!index || !!draft}
                onClick={() => go(0)}
              >
                <ChevronFirst size={21} />
              </button>
              <button
                aria-label="Lance anterior"
                disabled={!index || !!draft}
                onClick={() => go(index - 1)}
              >
                <ChevronLeft size={21} />
              </button>
              <button
                aria-label="Próximo lance"
                disabled={index === nodes.length - 1 || !!draft}
                onClick={() => go(index + 1)}
              >
                <ChevronRight size={21} />
              </button>
              <button
                aria-label="Último lance"
                disabled={index === nodes.length - 1 || !!draft}
                onClick={() => go(nodes.length - 1)}
              >
                <ChevronLast size={21} />
              </button>
            </nav>
          )}
        </section>
        <aside className="analysis">
          <div className="tabs">
            <button aria-pressed={!draft} onClick={() => setDraft(null)}>
              <SearchCheck size={18} /> Análise
            </button>
            <button
              aria-pressed={!!draft}
              onClick={() => {
                setDraft(draft ?? node.fen);
                setEditError("");
                setPromotion(null);
              }}
            >
              <Settings2 size={17} /> Editar posição
            </button>
          </div>
          <div className="panel">
            {draft !== null ? (
              <>
                <div className="panel-head">
                  <h2>Editar posição</h2>
                  <button
                    className="quiet"
                    aria-label="Sair do editor"
                    onClick={() => setDraft(null)}
                  >
                    <X size={18} />
                  </button>
                </div>
                <p>
                  Confira as peças antes de analisar. Para corrigir, escolha uma peça e toque na
                  casa.
                </p>
                <div className="palette">
                  {COLORS.flatMap((color) =>
                    ROLES.map((role) => (
                      <button
                        key={color + role}
                        aria-label={
                          roles[role] + (color === "white" ? " das brancas" : " das pretas")
                        }
                        aria-pressed={brush?.color === color && brush.role === role}
                        onClick={() => setBrush({ color, role })}
                      >
                        <span className={"token " + role + " " + color} />
                      </button>
                    )),
                  )}
                </div>
                <div className="actions">
                  <button aria-pressed={!brush} onClick={() => setBrush(null)}>
                    Apagar peça
                  </button>
                  <button
                    onClick={() => {
                      setDraft(EMPTY_FEN);
                      setEditError("");
                    }}
                  >
                    Limpar
                  </button>
                  <button
                    onClick={() => {
                      setDraft(INITIAL_FEN);
                      setEditError("");
                    }}
                  >
                    Posição inicial
                  </button>
                  <button
                    onClick={() => {
                      setDraft(rotateImagePosition(draft));
                      setEditError("");
                    }}
                  >
                    Girar peças
                  </button>
                </div>
                <div className="actions edit-footer">
                  <label>
                    Vez{" "}
                    <select
                      value={playingTurn}
                      onChange={(event) => {
                        setDraft(changeTurn(draft, event.target.value as Color));
                        setEditError("");
                      }}
                    >
                      <option value="white">Brancas</option>
                      <option value="black">Pretas</option>
                    </select>
                  </label>
                  <button className="primary" onClick={applyDraft}>
                    Analisar posição
                  </button>
                </div>
                {editError && (
                  <p role="alert" className="error">
                    {editError}
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="engine-head">
                  <button
                    className="quiet"
                    role="switch"
                    aria-label="Análise ao vivo"
                    aria-checked={live}
                    onClick={() => setLive(!live)}
                  >
                    {live ? <Pause size={19} /> : <Play size={19} />}
                  </button>
                  <h2>Stockfish</h2>
                  <div>
                    <small>AVAL.</small>
                    {score}
                  </div>
                  <div>
                    <small>PROF.</small>
                    {result?.depth ?? "—"}
                  </div>
                  <div>
                    <small>NÓS</small>
                    {result
                      ? Intl.NumberFormat("pt-BR", {
                          notation: "compact",
                          maximumFractionDigits: 1,
                        }).format(result.nodes)
                      : "—"}
                  </div>
                </div>
                <div className="suggestion">
                  {engineError ||
                    (finished ? (
                      "Posição final"
                    ) : !live ? (
                      "Análise pausada"
                    ) : result ? (
                      <>
                        <strong className={evaluation! < 0 ? "negative" : ""}>{score}</strong>
                        <span>
                          {variation(node.fen, result.pv)
                            .slice(0, 10)
                            .map((san, i) => {
                              const ply = i + (pos.turn === "black" ? 1 : 0);
                              return (
                                <span key={i}>
                                  {ply % 2 === 0 || !i ? (
                                    <small>
                                      {pos.fullmoves + Math.floor(ply / 2)}
                                      {ply % 2 ? "…" : "."}{" "}
                                    </small>
                                  ) : null}
                                  {san}{" "}
                                </span>
                              );
                            })}
                        </span>
                      </>
                    ) : (
                      "Analisando…"
                    ))}
                </div>
                <label className="engine-speed">
                  Tempo por posição{" "}
                  <select value={time} onChange={(event) => setTime(Number(event.target.value))}>
                    <option value="600">Rápido · 0,6 s</option>
                    <option value="1000">Normal · 1 s</option>
                    <option value="3500">Profundo · 3,5 s</option>
                  </select>
                </label>
              </>
            )}
          </div>
          <div className="actions tools">
            <button onClick={() => openImport("pgn")}>
              <FileInput size={17} /> Importar PGN
            </button>
            <button onClick={() => openImport("fen")}>
              <ScanLine size={17} /> Importar FEN
            </button>
          </div>
          {!draft && (
            <div className="panel moves-panel">
              <div className="panel-head">
                <h2>Lances</h2>
                <button
                  className="quiet"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(draft ?? node.fen);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    } catch {
                      openImport("fen");
                    }
                  }}
                >
                  <Clipboard size={16} /> {copied ? "Copiado" : "Copiar FEN"}
                </button>
              </div>
              {nodes.length > 1 && (
                <div className="sides">
                  <span>
                    <i className="turn-dot white" />
                    {players.white || "Brancas"}
                  </span>
                  <span>
                    <i className="turn-dot black" />
                    {players.black || "Pretas"}
                  </span>
                </div>
              )}
              {nodes.length === 1 ? (
                <p>Jogue no tabuleiro ou importe uma partida.</p>
              ) : (
                <div
                  className="moves"
                  ref={movesRef}
                  data-start={nodes[1]?.label?.endsWith("…") ? "black" : "white"}
                >
                  {nodes.slice(1).map((entry, i) => (
                    <button
                      key={i}
                      aria-current={index === i + 1 ? "step" : undefined}
                      onClick={() => {
                        setDraft(null);
                        setPromotion(null);
                        go(i + 1);
                      }}
                    >
                      <span>{entry.label?.endsWith("…") && i > 0 ? "" : entry.label}</span>{" "}
                      {entry.san}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </main>
      <footer>
        <a href="/cookieboard-web-source.tar.gz">Código-fonte</a>
        <a href="https://github.com/nmrugg/stockfish.js/tree/v19.0.2">Stockfish.js</a>
        <a href="/photo-model-notice.txt">ChessQueries · Joël Seytre</a>
      </footer>
      {mode && (
        <dialog ref={dialog} onCancel={() => setMode(null)}>
          <div className="panel-head">
            <h2>
              {mode === "photo"
                ? "Importar tabuleiro de uma foto"
                : "Importar " + mode.toUpperCase()}
            </h2>
            <button className="quiet" aria-label="Fechar" onClick={() => setMode(null)}>
              <X size={22} />
            </button>
          </div>
          {mode === "photo" ? (
            <PhotoImport
              onRead={(placement, bottom, detail) => {
                setDraft(imagePosition(placement, bottom, playingTurn, detail));
                setOrientation(bottom);
                setBrush(null);
                setEditError("");
                setMode(null);
              }}
            />
          ) : (
            <>
              <label className="input-label">
                {mode.toUpperCase()}
                <textarea
                  rows={mode === "pgn" ? 6 : 3}
                  autoFocus
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setImportError("");
                  }}
                />
              </label>
              {mode === "pgn" && (
                <label className="button file-pgn">
                  <FileInput size={17} /> Abrir arquivo PGN
                  <input
                    type="file"
                    accept=".pgn,text/plain"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (file) setText(await file.text());
                    }}
                  />
                </label>
              )}
              {importError && (
                <p className="error" role="alert">
                  {importError}
                </p>
              )}
              <button className="primary" onClick={applyImport}>
                Carregar posição
              </button>
            </>
          )}
        </dialog>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
