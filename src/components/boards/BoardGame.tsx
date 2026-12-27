import { ActionIcon, Button, Group, Portal, SegmentedControl } from "@mantine/core";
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
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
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
import { positionFromFen } from "@/utils/chessops";
import type { GameHeaders } from "@/utils/treeReducer";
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
import { PlaySetup } from "./PlaySetup";
import { botConfig, botEngine, TIME_PRESETS } from "@/utils/botLevels";
import type { LocalEngine } from "@/utils/engines";
import type { TrainingLine } from "@/utils/accounts/opponent";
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
  const activeTab = useAtomValue(activeTabAtom);

  const [editingMode, toggleEditingMode] = useToggle();
  const [selectedPiece, setSelectedPiece] = useState<Piece | null>(null);

  const inputColor = useAtomValue(gameInputColorAtom);
  const player1Settings = useAtomValue(gamePlayer1SettingsAtom);
  const player2Settings = useAtomValue(gamePlayer2SettingsAtom);
  const manual = useAtomValue(gameManualAtom);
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
  const [useProfile, setUseProfile] = useState(false);
  const [starting, setStarting] = useState(false);
  const profileMode = useProfile && !manual;
  const setup = usePlayerProfile(profileMode && gameState === "settingUp");
  const profile = profileMode ? setup.profile : undefined;
  const stockfish =
    engines?.find(
      (e): e is LocalEngine => e.type === "local" && (e.bundled || /stockfish/i.test(e.name)),
    ) ?? null;

  /** The person against the computer, from the level and time picked in the setup. */
  function levelPlayers(): { me: OpponentSettings; computer: OpponentSettings } {
    const preset = TIME_PRESETS.find((p) => p.id === timeChoice);
    const timeControl =
      timeChoice === "none"
        ? undefined
        : preset
          ? { seconds: preset.seconds, increment: preset.increment }
          : customTime;
    const account = sessions[0];
    const me: OpponentSettings = {
      type: "human",
      name:
        account?.player ||
        account?.chessCom?.username ||
        account?.lichess?.username ||
        t("Board.Opponent.DefaultName"),
      timeControl,
    };
    if (profile && setup.source) {
      return {
        me,
        computer: {
          type: "engine",
          engine: stockfish,
          go: { t: "Time", c: 220 },
          engineSettings: [
            { name: "Threads", value: 1 },
            { name: "Hash", value: 32 },
          ],
          timeControl,
          bot: {
            name: t("Profile.Opponent", { player: setup.source.player }),
            elo: profile.rating || null,
            mistakeChance: null,
          },
        },
      };
    }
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

  function getPlayers(line?: TrainingLine) {
    const isPlayer1White = line
      ? !line.opponentWhite
      : inputColor === "random"
        ? Math.random() > 0.5
        : inputColor === "white";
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

  function getTreeMoves(): string[] {
    const moves: string[] = [];
    let node = root;
    while (node.children.length > 0) {
      node = node.children[0];
      if (node.move) {
        moves.push(makeUci(node.move));
      }
    }
    return moves;
  }

  const unavailable = profileMode
    ? !stockfish || !profile || !setup.total || setup.updating
    : !manual && !bot;
  async function startGame(line?: TrainingLine) {
    if (starting || unavailable) return;
    setStarting(true);
    const playerSettings = getPlayers(line);
    setPlayers(playerSettings);

    const boardOrientation =
      playerSettings.black.type === "human" && playerSettings.white.type === "engine"
        ? "black"
        : "white";

    const newGameId = `${activeTab}-game`;
    setGameId(newGameId);

    const initialMoves = line?.moves ?? getTreeMoves();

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
      profile: profile ?? null,
      openingBook:
        !profileMode && openingBookEnabled && openingBookPath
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
      if (whiteIsEngine && blackIsEngine) {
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
        ...headers,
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
    } catch (err) {
      console.error("Failed to start game:", err);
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
    if (!gameId || gameState !== "playing") return;
    cgRef.current?.cancelPremove();
    const result = await commands.takeBackGameMove(gameId, null);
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

  function previewColor(color: GameInputColor) {
    setHeaders({
      ...headers,
      fen: root.fen,
      orientation: color === "black" ? "black" : "white",
    });
  }

  const settingUp = gameState === "settingUp";
  const editing = settingUp && editingMode;

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <Board
          editingMode={gameState === "settingUp" && editingMode}
          viewOnly={gameState !== "playing" && !editingMode}
          disableVariations
          boardRef={boardRef}
          movable={gameState === "settingUp" && editingMode ? "none" : movable}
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
              canTakeBack={gameState === "playing" && onePlayerIsEngine}
              onTakeBack={onTakeBack}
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
                  <PlaySetup
                    onColor={previewColor}
                    profileMode={profileMode}
                    onProfile={setUseProfile}
                    setup={{
                      ...setup,
                      trainLine:
                        root.fen === INITIAL_FEN &&
                        !root.children.length &&
                        !unavailable &&
                        !starting
                          ? startGame
                          : undefined,
                    }}
                    stockfish={stockfish}
                  />
                )}
              </PanelScroll>
              <Button
                mt="auto"
                size="lg"
                style={{ flexShrink: 0 }}
                onClick={() => void startGame()}
                loading={starting}
                disabled={error !== null || unavailable}
                leftSection={<IconPlayerPlay size={20} />}
              >
                {t("SideBar.Play")}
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
