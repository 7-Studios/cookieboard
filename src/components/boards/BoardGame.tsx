import { ActionIcon, Alert, Button, Group, Portal, SegmentedControl } from "@mantine/core";
import { useToggle } from "@mantine/hooks";
import {
  IconFileText,
  IconFlag,
  IconPlayerPlay,
  IconPlus,
  IconX,
  IconZoomCheck,
} from "@tabler/icons-react";
import type { Piece } from "chessops";
import { makeUci, parseUci } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import type { Outcome } from "@/bindings";
import {
  commands,
  type EngineLog,
  events,
  type GameConfig,
  type GameResult,
  type PlayerConfig,
} from "@/bindings";
import type { ChessgroundRef } from "@/chessground/Chessground";
import {
  activeTabAtom,
  flipBoardAfterMoveAtom,
  currentGameIdAtom,
  currentGameStateAtom,
  currentPlayersAtom,
  enginesAtom,
  gameBotEngineAtom,
  gameBotLevelAtom,
  gameCustomTimeAtom,
  type GameInputColor,
  gameInputColorAtom,
  gameManualAtom,
  gameTimeChoiceAtom,
  gameOpeningBookEnabledAtom,
  gameOpeningBookMaxPlyAtom,
  gameOpeningBookPathAtom,
  gamePlayer1SettingsAtom,
  gamePlayer2SettingsAtom,
  sessionsAtom,
  tabsAtom,
} from "@/state/atoms";
import { keyMapAtom } from "@/state/keybinds";
import { type PlayKind, trainingAtom } from "@/state/training";
import { getMainLine, getPGN } from "@/utils/chess";
import { positionFromFen } from "@/utils/chessops";
import { createTab } from "@/utils/tabs";
import { defaultTree, type GameHeaders } from "@/utils/treeReducer";
import { unwrap } from "@/utils/unwrap";
import EngineLogsView from "../common/EngineLogsView";
import GameInfo from "../common/GameInfo";
import GameNotation from "../common/GameNotation";
import MoveControls from "../common/MoveControls";
import { TreeStateContext } from "../common/TreeStateContext";
import Board from "./Board";
import BoardControls from "./BoardControls";
import { BoardPanel, PanelContent, PanelMoves, PanelScroll } from "./BoardPanel";
import EditingCard from "./EditingCard";
import type { OpponentSettings } from "./OpponentForm";
import { PlayKindSwitch, PlaySetup } from "./PlaySetup";
import prepClasses from "./prep/prep.module.css";
import { PrepPanel } from "./prep/PrepPanel";
import { TrainingPanel } from "./prep/TrainingPanel";
import { TrainingSummary } from "./prep/TrainingSummary";
import { type GameStart, useTraining } from "./prep/useTraining";
import { botConfig, botEngine, TIME_PRESETS } from "@/utils/botLevels";
import type { LocalEngine } from "@/utils/engines";
import { usePlayerProfile } from "@/utils/accounts/usePlayerProfile";
import { playSoundEvent } from "@/utils/sound";

function gameResultToOutcome(result: GameResult): Outcome {
  if (result.type === "whiteWins") return "1-0";
  if (result.type === "blackWins") return "0-1";
  return "1/2-1/2";
}

type BackendMove = { uci: string; clock: number | null };

function mapBackendMoves(moves: { uci: string; clock: bigint | null }[]): BackendMove[] {
  return moves.map((m) => ({
    uci: m.uci,
    clock: m.clock !== null ? Number(m.clock) : null,
  }));
}

function BoardGame() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useAtom(activeTabAtom);

  const [editingMode, toggleEditingMode] = useToggle();
  const [selectedPiece, setSelectedPiece] = useState<Piece | null>(null);

  const inputColor = useAtomValue(gameInputColorAtom);
  const player1Settings = useAtomValue(gamePlayer1SettingsAtom);
  const player2Settings = useAtomValue(gamePlayer2SettingsAtom);
  const [manual, setManual] = useAtom(gameManualAtom);
  const level = useAtomValue(gameBotLevelAtom);
  const botEngineId = useAtomValue(gameBotEngineAtom);
  const timeChoice = useAtomValue(gameTimeChoiceAtom);
  const customTime = useAtomValue(gameCustomTimeAtom);
  const engines = useAtomValue(enginesAtom);
  const sessions = useAtomValue(sessionsAtom);
  const bot = botEngine(
    (engines ?? []).filter((e): e is LocalEngine => e.type === "local"),
    botEngineId,
  );

  const [gameState, setGameState] = useAtom(currentGameStateAtom);
  const [starting, setStarting] = useState(false);
  const setTraining = useSetAtom(trainingAtom);
  const setup = usePlayerProfile(gameState === "settingUp");
  const profileMode = setup.kind !== "normal";
  const stockfish =
    engines?.find(
      (e): e is LocalEngine => e.type === "local" && (e.bundled || /stockfish/i.test(e.name)),
    ) ?? null;

  /** The person, with the time picked in the setup. */
  function person(): OpponentSettings {
    const preset = TIME_PRESETS.find((p) => p.id === timeChoice);
    const timeControl =
      timeChoice === "none"
        ? undefined
        : preset
          ? { seconds: preset.seconds, increment: preset.increment }
          : customTime;
    const account = sessions[0];
    return {
      type: "human",
      name:
        account?.player ||
        account?.chessCom?.username ||
        account?.lichess?.username ||
        t("Board.Opponent.DefaultName"),
      timeControl,
    };
  }

  /** The engine that plays as the player of a profile. */
  function profilePlayer(player: string, rating: number | null): OpponentSettings {
    return {
      type: "engine",
      engine: stockfish,
      go: { t: "Time", c: 220 },
      engineSettings: [
        { name: "Threads", value: 1 },
        { name: "Hash", value: 32 },
      ],
      bot: { name: t("Profile.Opponent", { player }), elo: rating, mistakeChance: null },
    };
  }

  /** The person against the computer, from the level picked in the setup. */
  function levelPlayers(): { me: OpponentSettings; computer: OpponentSettings } {
    const me = person();
    const { timeControl } = me;
    if (level === "max") {
      return {
        me,
        computer: {
          type: "engine",
          engine: bot,
          go: { t: "Time", c: 1000 },
          timeControl,
          bot: {
            name: bot?.name ?? t("Common.Engine"),
            elo: bot?.elo ?? null,
            mistakeChance: null,
          },
        },
      };
    }
    const config = botConfig(level);
    return {
      me,
      computer: {
        type: "engine",
        engine: bot,
        go: config.go,
        engineSettings: config.settings,
        timeControl,
        bot: {
          name: t("Play.Computer"),
          elo: level,
          mistakeChance: config.mistakeChance,
        },
      },
    };
  }

  function getPlayers() {
    const isPlayer1White = inputColor === "random" ? Math.random() > 0.5 : inputColor === "white";
    const { me, computer } = levelPlayers();
    const [first, second] = manual ? [player1Settings, player2Settings] : [me, computer];
    return isPlayer1White ? { white: first, black: second } : { white: second, black: first };
  }

  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const headers = useStore(store, (s) => s.headers);
  const setFen = useStore(store, (s) => s.setFen);
  const setHeaders = useStore(store, (s) => s.setHeaders);
  const setResult = useStore(store, (s) => s.setResult);
  const appendMove = useStore(store, (s) => s.appendMove);
  const resetTree = useStore(store, (s) => s.reset);

  const [, setTabs] = useAtom(tabsAtom);
  const autoFlipBoard = useAtomValue(flipBoardAfterMoveAtom);

  const boardRef = useRef(null);
  const cgRef = useRef<ChessgroundRef>(null);
  const [players, setPlayers] = useAtom(currentPlayersAtom);

  const [whiteTime, setWhiteTime] = useState<number | null>(null);
  const [blackTime, setBlackTime] = useState<number | null>(null);
  const [gameId, setGameId] = useAtom(currentGameIdAtom);

  const [logsOpened, toggleLogsOpened] = useToggle();
  const [logsColor, setLogsColor] = useState<"white" | "black">("white");
  const [engineLogs, setEngineLogs] = useState<EngineLog[]>([]);
  const openingBookPath = useAtomValue(gameOpeningBookPathAtom);
  const openingBookEnabled = useAtomValue(gameOpeningBookEnabledAtom);
  const openingBookMaxPly = useAtomValue(gameOpeningBookMaxPlyAtom);

  const hasEngine = players.white.type === "engine" || players.black.type === "engine";

  const isPlayerVsEngine =
    (players.white.type === "human" && players.black.type === "engine") ||
    (players.black.type === "human" && players.white.type === "engine");

  const isHumanVsHuman = players.white.type === "human" && players.black.type === "human";

  const fetchEngineLogs = useCallback(async () => {
    if (!gameId || !hasEngine) return;
    let color = logsColor;
    if (players.white.type === "human" && players.black.type === "engine") {
      color = "black";
    } else if (players.black.type === "human" && players.white.type === "engine") {
      color = "white";
    }
    const result = await commands.getGameEngineLogs(gameId, color);
    if (result.status === "ok") {
      setEngineLogs(result.data);
    }
  }, [gameId, logsColor, hasEngine, players.white.type, players.black.type]);

  useEffect(() => {
    if (logsOpened) {
      fetchEngineLogs();
    }
  }, [logsOpened, fetchEngineLogs]);

  const syncTreeWithMoves = useCallback(
    (backendMoves: BackendMove[]) => {
      const treeMoves: string[] = [];
      const root = store.getState().root;
      let node = root;
      while (node.children.length > 0) {
        node = node.children[0];
        if (node.move) {
          treeMoves.push(makeUci(node.move));
        }
      }

      let needsReset = false;
      for (let i = 0; i < treeMoves.length; i++) {
        if (i >= backendMoves.length || treeMoves[i] !== backendMoves[i].uci) {
          needsReset = true;
          break;
        }
      }

      // Moves taken back leave the rest of the game as it is, with its arrows and clocks.
      const kept = backendMoves.length;
      if (kept < treeMoves.length && backendMoves.every((move, i) => move.uci === treeMoves[i])) {
        const { deleteMove, goToMove } = store.getState();
        deleteMove(Array<number>(kept + 1).fill(0));
        goToMove(Array<number>(kept).fill(0));
        return true;
      }

      if (needsReset) {
        setFen(root.fen);
        for (const move of backendMoves) {
          const parsed = parseUci(move.uci);
          if (parsed) {
            appendMove({
              payload: parsed,
              clock: move.clock !== null ? Number(move.clock) : undefined,
            });
          }
        }
        return true;
      }

      if (backendMoves.length > treeMoves.length) {
        const firstMover = root.fen.split(" ")[1] === "b" ? "black" : "white";
        for (let i = treeMoves.length; i < backendMoves.length; i++) {
          const move = backendMoves[i];
          const parsed = parseUci(move.uci);
          if (parsed) {
            const mover = i % 2 === 0 ? firstMover : firstMover === "white" ? "black" : "white";
            appendMove({
              payload: parsed,
              clock: move.clock !== null ? Number(move.clock) : undefined,
              // chess.com plays a different sound for the opponent's moves.
              opponent: isPlayerVsEngine && players[mover].type === "engine",
            });
          }
        }
        return true;
      }

      return false;
    },
    [store, setFen, appendMove, isPlayerVsEngine, players],
  );

  function changeToAnalysisMode() {
    setTabs((prev) =>
      prev.map((tab) => (tab.value === activeTab ? { ...tab, type: "analysis" } : tab)),
    );
  }

  const [pos, error] = useMemo(() => {
    let node = root;
    while (node.children.length > 0) {
      node = node.children[0];
    }
    return positionFromFen(node.fen);
  }, [root]);

  useEffect(() => {
    if (gameState !== "playing" || !isHumanVsHuman || !autoFlipBoard || !pos) return;

    const { headers, setHeaders } = store.getState();
    if (headers.orientation !== pos.turn) {
      setHeaders({ ...headers, orientation: pos.turn });
    }
  }, [gameState, isHumanVsHuman, autoFlipBoard, pos, headers.orientation, store]);

  function toPlayerConfig(settings: OpponentSettings): PlayerConfig {
    if (settings.type === "human") {
      return {
        type: "human",
        name: settings.name || t("Board.Opponent.DefaultName"),
      };
    }
    return {
      type: "engine",
      name: settings.bot?.name ?? settings.engine?.name ?? t("Common.Engine"),
      path: settings.engine?.path ?? "",
      options: (settings.engineSettings ?? settings.engine?.settings ?? [])
        .filter((s) => s.name !== "MultiPV")
        .map((s) => ({
          name: s.name,
          value: s.value?.toString() ?? "",
        })),
      // A limited computer keeps its short search even with a clock.
      go: settings.timeControl && settings.bot?.mistakeChance == null ? null : settings.go,
      mistake_chance: settings.bot?.mistakeChance ?? null,
    };
  }

  const unavailable = !manual && !bot;
  /** Starts a game from the setup, or one against a profile. False when it could not start. */
  async function startGame(game?: GameStart): Promise<boolean> {
    if (starting || (!game && unavailable)) return false;
    setStarting(true);
    if (!game) setTraining(null);
    const playerSettings = game?.players ?? getPlayers();
    setPlayers(playerSettings);

    const boardOrientation =
      playerSettings.black.type === "human" && playerSettings.white.type === "engine"
        ? "black"
        : "white";

    const newGameId = `${activeTab}-game`;
    setGameId(newGameId);

    const initialMoves = game?.moves ?? getMainLine(root);

    const config: GameConfig = {
      white: toPlayerConfig(playerSettings.white),
      black: toPlayerConfig(playerSettings.black),
      whiteTimeControl: playerSettings.white.timeControl
        ? {
            initialTime: playerSettings.white.timeControl.seconds,
            increment: playerSettings.white.timeControl.increment ?? 0,
          }
        : null,
      blackTimeControl: playerSettings.black.timeControl
        ? {
            initialTime: playerSettings.black.timeControl.seconds,
            increment: playerSettings.black.timeControl.increment ?? 0,
          }
        : null,
      initialFen: root.fen === INITIAL_FEN ? null : root.fen,
      initialMoves,
      firstPly: game?.firstPly ?? null,
      profile: game?.profile ?? null,
      openingBook:
        !game && openingBookEnabled && openingBookPath
          ? { path: openingBookPath, maxPly: Math.max(1, openingBookMaxPly) }
          : null,
    } as GameConfig;

    try {
      const result = await commands.startGame(newGameId, config);
      const state = unwrap(result);

      setWhiteTime(state.whiteTime !== null ? Number(state.whiteTime) : null);
      setBlackTime(state.blackTime !== null ? Number(state.blackTime) : null);

      setGameState("playing");
      playSoundEvent("game-start", { force: true });

      setFen(state.initialFen);
      store.setState({ report: { inProgress: false } });
      const fresh = store.getState().headers;
      setHeaders({ ...fresh, result: "*", other: { ...fresh.other, Termination: "" } });
      for (const move of mapBackendMoves(state.moves)) {
        const parsed = parseUci(move.uci);
        if (parsed) {
          appendMove({
            payload: parsed,
            clock: move.clock ?? undefined,
          });
        }
      }

      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10).replace(/-/g, ".");
      const timeStr = now.toISOString().slice(11, 19);

      const whiteIsEngine = playerSettings.white.type === "engine";
      const blackIsEngine = playerSettings.black.type === "engine";
      let eventStr = "Casual Game";
      if (game?.event) {
        eventStr = game.event;
      } else if (whiteIsEngine && blackIsEngine) {
        eventStr = "Engine Match";
      } else if (whiteIsEngine || blackIsEngine) {
        eventStr = "Player vs Engine";
      } else {
        eventStr = "Player Match";
      }

      const formatTimeControl = (settings: OpponentSettings): string => {
        if (!settings.timeControl) return "-";
        const seconds = settings.timeControl.seconds / 1000;
        const increment = (settings.timeControl.increment ?? 0) / 1000;
        return increment ? `${seconds}+${increment}` : `${seconds}`;
      };

      const whiteTimeControl = formatTimeControl(playerSettings.white);
      const blackTimeControl = formatTimeControl(playerSettings.black);
      const sameTimeControl = whiteTimeControl === blackTimeControl;

      const newHeaders: Partial<GameHeaders> = {
        white: state.whitePlayer,
        black: state.blackPlayer,
        event: eventStr,
        site: "CookieBoard",
        date: dateStr,
        time: timeStr,
        time_control: undefined,
        orientation: boardOrientation,
      };

      if (sameTimeControl) {
        if (whiteTimeControl !== "-") {
          newHeaders.time_control = whiteTimeControl;
        }
      } else {
        newHeaders.white_time_control = whiteTimeControl;
        newHeaders.black_time_control = blackTimeControl;
      }

      if (playerSettings.white.type === "engine") {
        newHeaders.white_elo =
          (playerSettings.white.bot ?? playerSettings.white.engine)?.elo ?? undefined;
      }

      if (playerSettings.black.type === "engine") {
        newHeaders.black_elo =
          (playerSettings.black.bot ?? playerSettings.black.engine)?.elo ?? undefined;
      }

      setHeaders({
        ...store.getState().headers,
        white_time_control: undefined,
        black_time_control: undefined,
        white_elo: undefined,
        black_elo: undefined,
        ...newHeaders,
        fen: state.initialFen,
      });

      setTabs((prev) =>
        prev.map((tab) =>
          tab.value === activeTab
            ? { ...tab, name: `${state.whitePlayer} vs. ${state.blackPlayer}` }
            : tab,
        ),
      );
      return true;
    } catch (err) {
      console.error("Failed to start game:", err);
      return false;
    } finally {
      setStarting(false);
    }
  }

  const handleHumanMove = useCallback(
    async (uci: string, premove: boolean) => {
      if (!gameId || gameState !== "playing") return;
      try {
        await commands.makeGameMove(gameId, uci, premove);
      } catch (err) {
        console.error("Failed to make move:", err);
      }
    },
    [gameId, gameState],
  );

  const pendingMovesRef = useRef<{ uci: string; clock: number | null }[] | null>(null);
  const pendingTimesRef = useRef<{
    white: number | null;
    black: number | null;
  } | null>(null);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const THROTTLE_MS = 150;

  const syncTreeWithMovesRef = useRef(syncTreeWithMoves);
  syncTreeWithMovesRef.current = syncTreeWithMoves;

  const applyPendingUpdates = useCallback(() => {
    if (pendingMovesRef.current) {
      syncTreeWithMovesRef.current(pendingMovesRef.current);
      pendingMovesRef.current = null;
    }
    if (pendingTimesRef.current) {
      setWhiteTime(pendingTimesRef.current.white);
      setBlackTime(pendingTimesRef.current.black);
      pendingTimesRef.current = null;
    }
    throttleTimerRef.current = null;
  }, []);

  const scheduleUpdate = useCallback(() => {
    if (!throttleTimerRef.current) {
      throttleTimerRef.current = setTimeout(applyPendingUpdates, THROTTLE_MS);
    }
  }, [applyPendingUpdates]);

  const onTakeBack = useCallback(async () => {
    if (!gameId || gameState !== "playing") return false;
    cgRef.current?.cancelPremove();
    const result = await commands.takeBackGameMove(gameId, null);
    return result.status === "ok";
  }, [gameId, gameState]);

  useEffect(() => {
    if (gameState !== "playing" || !gameId) return;

    const currentGameId = gameId;

    const unlistenMove = events.gameMoveEvent.listen(({ payload }) => {
      if (payload.gameId !== currentGameId) return;

      pendingMovesRef.current = mapBackendMoves(payload.moves);
      pendingTimesRef.current = {
        white: payload.whiteTime !== null ? Number(payload.whiteTime) : null,
        black: payload.blackTime !== null ? Number(payload.blackTime) : null,
      };
      if (isPlayerVsEngine) applyPendingUpdates();
      else scheduleUpdate();
    });

    const unlistenClock = events.clockUpdateEvent.listen(({ payload }) => {
      if (payload.gameId !== currentGameId) return;
      setWhiteTime(payload.whiteTime !== null ? Number(payload.whiteTime) : null);
      setBlackTime(payload.blackTime !== null ? Number(payload.blackTime) : null);
    });

    const unlistenGameOver = events.gameOverEvent.listen(({ payload }) => {
      if (payload.gameId !== currentGameId) return;

      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
        throttleTimerRef.current = null;
      }
      pendingMovesRef.current = null;
      pendingTimesRef.current = null;

      syncTreeWithMovesRef.current(mapBackendMoves(payload.moves));

      setGameState("gameOver");
      setResult(gameResultToOutcome(payload.result), payload.result.reason);
      // When the position itself ends the game, the final move has already played the cue.
      const { reason } = payload.result;
      if (!["checkmate", "stalemate", "insufficientMaterial"].includes(reason))
        playSoundEvent("game-end", { force: true });
    });

    return () => {
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
        throttleTimerRef.current = null;
      }
      unlistenMove.then((f) => f());
      unlistenClock.then((f) => f());
      unlistenGameOver.then((f) => f());
    };
  }, [
    gameId,
    gameState,
    isPlayerVsEngine,
    applyPendingUpdates,
    scheduleUpdate,
    setGameState,
    setResult,
  ]);

  useEffect(() => {
    if (gameState === "playing" && gameId) {
      commands.getGameState(gameId).then((result) => {
        if (result.status === "ok") {
          const state = result.data;

          syncTreeWithMovesRef.current(mapBackendMoves(state.moves));

          setWhiteTime(state.whiteTime !== null ? Number(state.whiteTime) : null);
          setBlackTime(state.blackTime !== null ? Number(state.blackTime) : null);

          if (state.status !== "playing") {
            setGameState("gameOver");
            if (typeof state.status === "object" && "finished" in state.status) {
              const gameResult = state.status.finished.result;
              setResult(gameResultToOutcome(gameResult), gameResult.reason);
            }
          }
        }
      });
    }
  }, [gameId, gameState, setGameState, setResult]);

  const movable = useMemo(() => {
    if (players.white.type === "human" && players.black.type === "human") {
      return "turn";
    }
    if (players.white.type === "human") {
      return "white";
    }
    if (players.black.type === "human") {
      return "black";
    }
    return "none";
  }, [players]);

  const onePlayerIsEngine = players.white.type !== players.black.type;
  const isEngineVsEngine = players.white.type === "engine" && players.black.type === "engine";

  function getResignationLosingColor(): "white" | "black" {
    if (isPlayerVsEngine) {
      return players.white.type === "human" ? "white" : "black";
    }
    return pos?.turn === "white" ? "white" : "black";
  }

  async function handleAbort() {
    if (!gameId) return;
    await commands.abortGame(gameId);
    setGameState("gameOver");
    setResult("*");
  }

  async function handleResign() {
    if (!gameId) return;
    const losingColor = getResignationLosingColor();
    await commands.resignGame(gameId, losingColor);
  }

  async function handleNewGame() {
    setGameId(null);
    setGameState("settingUp");
    setWhiteTime(null);
    setBlackTime(null);
    resetTree();
  }

  const settingUp = gameState === "settingUp";
  const editing = settingUp && editingMode;
  const exploring = settingUp && profileMode && !editing && !!setup.memory;
  const training = useTraining({
    setup,
    engine: stockfish,
    phase: gameState,
    exploring,
    me: person(),
    opponent: profilePlayer,
    play: startGame,
    takeBack: onTakeBack,
    stop: handleAbort,
  });

  // The board takes the side and the names of the preparation.
  const rival =
    settingUp && profileMode
      ? (setup.source?.player ?? t("Databases.Game.Filters.Opponent"))
      : undefined;
  const rivalRating = setup.profile?.rating;
  const { rivalWhite } = setup;
  const human = person();
  const myName = human.type === "human" ? (human.name ?? "") : "";
  useEffect(() => {
    if (!rival) return;
    const { headers, setHeaders } = store.getState();
    const elo = rivalRating || undefined;
    setHeaders({
      ...headers,
      result: "*",
      white: rivalWhite ? rival : myName,
      black: rivalWhite ? myName : rival,
      white_elo: rivalWhite ? elo : undefined,
      black_elo: rivalWhite ? undefined : elo,
      orientation: rivalWhite ? "black" : "white",
    });
  }, [rival, rivalRating, rivalWhite, myName, store]);

  // A position set up while preparing is played against the profile, not the computer.
  const preparing = profileMode && !!setup.memory;
  async function playEdited() {
    if (!preparing) return void (await startGame());
    toggleEditingMode(false);
    await training.begin();
  }

  function changeKind(kind: PlayKind) {
    setup.setKind(kind);
    if (kind !== "normal") setManual(false);
    if (kind === "normal") resetTree();
  }

  /** Back to the explorer, with the lines it had. */
  async function backToPreparation() {
    const { explored } = training;
    await handleNewGame();
    if (explored) {
      const { headers, setState } = store.getState();
      const { fen } = explored.root;
      setState({ ...defaultTree(fen), ...explored, headers: { ...headers, fen } });
    }
  }

  /** The game so far in a tab of its own, while this one goes on. */
  async function analyzeCopy() {
    const { headers, root, position } = store.getState();
    const pgn = getPGN(root, {
      headers: { ...headers, fen: root.fen },
      variations: false,
      comments: false,
      glyphs: false,
      extraMarkups: false,
    });
    await createTab({
      tab: { name: `${headers.white} vs. ${headers.black}`, type: "analysis" },
      setTabs,
      setActiveTab,
      pgn,
      headers: { ...headers, fen: root.fen },
      position,
    });
  }

  const keyMap = useAtomValue(keyMapAtom);
  const plainTakeBack = gameState === "playing" && onePlayerIsEngine && !training.training;
  const takeBackMove = () => void (training.training ? training.undo() : onTakeBack());
  useHotkeys(keyMap.TAKE_BACK.keys, takeBackMove, {
    enabled: plainTakeBack || training.canTakeBack,
    preventDefault: true,
  });

  function previewColor(color: GameInputColor) {
    setHeaders({
      ...headers,
      fen: root.fen,
      orientation: color === "black" ? "black" : "white",
    });
  }

  const kindSwitch = (
    <PlayKindSwitch value={manual ? "normal" : setup.kind} onChange={changeKind} />
  );
  const lost = training.failed && (
    <Alert color="red" style={{ flexShrink: 0 }}>
      {t("Prep.StartFailed")}
    </Alert>
  );

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <Board
          editingMode={gameState === "settingUp" && editingMode}
          viewOnly={gameState !== "playing" && !editingMode && !exploring}
          disableVariations={!exploring}
          exploring={exploring}
          evaluation={training.evaluation}
          marks={training.marks}
          boardRef={boardRef}
          movable={editing ? "none" : exploring ? "turn" : movable}
          whiteTime={gameState === "playing" ? (whiteTime ?? undefined) : undefined}
          blackTime={gameState === "playing" ? (blackTime ?? undefined) : undefined}
          onMove={handleHumanMove}
          selectedPiece={selectedPiece}
          cgRef={cgRef}
          enablePremoves={isPlayerVsEngine && gameState === "playing"}
          controls={
            <BoardControls
              editingMode={editing}
              toggleEditingMode={toggleEditingMode}
              dirty={false}
              canTakeBack={plainTakeBack}
              onTakeBack={takeBackMove}
              disableVariations
              allowEditing={settingUp}
              hideModeSwitch
            />
          }
        />
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <BoardPanel>
          {logsOpened ? (
            <PanelContent only>
              <EngineLogsView
                logs={engineLogs}
                onRefresh={fetchEngineLogs}
                additionalControls={
                  <>
                    {isEngineVsEngine ? (
                      <SegmentedControl
                        value={logsColor}
                        onChange={(value) => setLogsColor(value as "white" | "black")}
                        data={[
                          { value: "white", label: t("Fen.White") },
                          { value: "black", label: t("Fen.Black") },
                        ]}
                      />
                    ) : (
                      <div />
                    )}
                    <ActionIcon
                      flex={0}
                      aria-label={t("Common.Back")}
                      onClick={() => toggleLogsOpened()}
                    >
                      <IconX size="1.2rem" />
                    </ActionIcon>
                  </>
                }
              />
            </PanelContent>
          ) : settingUp && profileMode && !editing ? (
            <PanelContent only>
              <div className={prepClasses.prep}>
                {kindSwitch}
                {lost}
                <PrepPanel
                  setup={setup}
                  engine={stockfish}
                  atStart={training.node.fen === INITIAL_FEN}
                  finished={positionFromFen(training.node.fen)[0]?.isEnd() ?? true}
                  starting={starting}
                  onPlay={() => void training.begin()}
                />
              </div>
            </PanelContent>
          ) : training.training && gameState === "gameOver" ? (
            <>
              {lost}
              <TrainingSummary
                training={training.training}
                moves={training.moves}
                initialFen={root.fen}
                report={training.report}
                analysing={training.analysing}
                actions={{
                  repeat: () => void training.repeat(),
                  playAgain: () => void training.playAgain(),
                  playFrom: (ply) => void training.playFrom(ply),
                  takeBack: training.canTakeBack ? takeBackMove : null,
                  review: changeToAnalysisMode,
                  back: () => void backToPreparation(),
                }}
              />
            </>
          ) : training.training ? (
            <TrainingPanel
              training={training.training}
              hint={training.hint}
              canHint={training.canHint}
              canTakeBack={training.canTakeBack}
              fen={training.node.fen}
              before={training.parent?.fen ?? null}
              san={training.node.san}
              actions={{
                hint: training.ask,
                closeHint: training.closeHint,
                takeBack: takeBackMove,
                restart: () => void training.restart(),
                toggleAids: training.toggleAids,
                analyze: () => void analyzeCopy(),
                end: () =>
                  void (training.training?.mode === "simulation" ? handleResign() : handleAbort()),
              }}
            />
          ) : settingUp ? (
            <PanelContent only>
              <PanelScroll>
                {editing ? (
                  <EditingCard
                    boardRef={boardRef}
                    setEditingMode={toggleEditingMode}
                    selectedPiece={selectedPiece}
                    setSelectedPiece={setSelectedPiece}
                  />
                ) : (
                  <PlaySetup onColor={previewColor} kindSwitch={kindSwitch} />
                )}
              </PanelScroll>
              <Button
                mt="auto"
                size="lg"
                style={{ flexShrink: 0 }}
                onClick={() => void playEdited()}
                loading={starting}
                disabled={error !== null || (preparing ? !stockfish : unavailable)}
                leftSection={<IconPlayerPlay size={20} />}
              >
                {t(preparing ? "Prep.Play.Position" : "SideBar.Play")}
              </Button>
            </PanelContent>
          ) : (
            <>
              <PanelContent>
                <PanelScroll>
                  <GameInfo headers={headers} />
                </PanelScroll>
                <Group grow gap="xs">
                  {gameState === "gameOver" ? (
                    <>
                      <Button
                        onClick={() => changeToAnalysisMode()}
                        leftSection={<IconZoomCheck size={18} />}
                      >
                        {t("Play.Review")}
                      </Button>
                      <Button
                        variant="default"
                        onClick={handleNewGame}
                        leftSection={<IconPlus size={18} />}
                      >
                        {t("Play.NewGame")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="default"
                      onClick={isEngineVsEngine ? handleAbort : handleResign}
                      leftSection={isEngineVsEngine ? <IconX size={18} /> : <IconFlag size={18} />}
                    >
                      {t(isEngineVsEngine ? "Play.Abort" : "Play.Resign")}
                    </Button>
                  )}
                  {hasEngine && (
                    <Button
                      variant="default"
                      onClick={() => toggleLogsOpened()}
                      leftSection={<IconFileText size={18} />}
                    >
                      {t("Board.Menu.Logs")}
                    </Button>
                  )}
                </Group>
              </PanelContent>
              <PanelMoves>
                <GameNotation topBar />
                <MoveControls />
              </PanelMoves>
            </>
          )}
        </BoardPanel>
      </Portal>
    </>
  );
}

export default BoardGame;
