import equal from "fast-deep-equal";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { startTransition, useContext, useEffect, useMemo } from "react";
import { match } from "ts-pattern";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { type EngineOptions, events, type GoMode } from "@/bindings";
import {
  activeTabAtom,
  currentThreatAtom,
  engineMovesFamily,
  engineProgressFamily,
  enginesAtom,
  firstEngineWithLinesFamily,
  startPositionAnalysisAtom,
  tabEngineSettingsFamily,
} from "@/state/atoms";
import { getVariationLine } from "@/utils/chess";
import { getBestMoves as chessdbGetBestMoves } from "@/utils/chessdb/api";
import { positionFromFen } from "@/utils/chessops";
import {
  type Engine,
  type LocalEngine,
  engineSearchPosition,
  getBestMoves as localGetBestMoves,
  stopEngine,
} from "@/utils/engines";
import { getBestMoves as lichessGetBestMoves } from "@/utils/lichess/api";
import { TreeStateContext } from "../common/TreeStateContext";

function EvalListener() {
  const engines = useAtomValue(enginesAtom);
  const activeTab = useAtomValue(activeTabAtom);
  const startPositionAnalysis = useSetAtom(startPositionAnalysisAtom);
  useEffect(() => {
    startPositionAnalysis();
  }, [activeTab, engines, startPositionAnalysis]);
  const threat = useAtomValue(currentThreatAtom);
  const store = useContext(TreeStateContext)!;
  const fen = useStore(store, (s) => s.root.fen);

  const moves = useStore(
    store,
    useShallow((s) => getVariationLine(s.root, s.position)),
  );

  const currentFen = useStore(store, (s) => s.currentNode().fen);
  const [pos] = useMemo(() => positionFromFen(currentFen), [currentFen]);
  const isGameOver = !pos || pos.isEnd();
  const search = useMemo(
    () => engineSearchPosition(fen, moves, pos, threat),
    [fen, moves, pos, threat],
  );

  const firstEngineWithLines = useAtomValue(
    firstEngineWithLinesFamily({
      fen: search.fen,
      gameMoves: search.moves,
    }),
  );

  return (engines ?? [])
    .filter((e) => e.loaded)
    .map((e) => (
      <EngineListener
        key={e.id}
        engine={e}
        firstEngineWithLines={firstEngineWithLines}
        isGameOver={isGameOver}
        currentFen={currentFen}
        searchingFen={search.fen}
        searchingMoves={search.moves}
        searchKey={search.key}
      />
    ));
}

function EngineListener({
  engine,
  firstEngineWithLines,
  isGameOver,
  currentFen,
  searchingFen,
  searchingMoves,
  searchKey,
}: {
  engine: Engine;
  firstEngineWithLines: string | null;
  isGameOver: boolean;
  currentFen: string;
  searchingFen: string;
  searchingMoves: string[];
  searchKey: string;
}) {
  const store = useContext(TreeStateContext)!;
  const setScore = useStore(store, (s) => s.setScore);
  const activeTab = useAtomValue(activeTabAtom);

  const [, setProgress] = useAtom(engineProgressFamily({ engine: engine.id, tab: activeTab! }));

  const [, setEngineVariation] = useAtom(engineMovesFamily({ engine: engine.id, tab: activeTab! }));
  const [settings] = useAtom(
    tabEngineSettingsFamily({
      engineId: engine.id,
      defaultSettings: engine.settings ?? undefined,
      defaultGo: engine.go ?? undefined,
      tab: activeTab!,
    }),
  );
  useEffect(() => {
    if (!settings.enabled) return;
    let active = true;
    const unlisten = events.bestMovesPayload.listen(({ payload }) => {
      if (
        !active ||
        payload.engine !== engine.id ||
        payload.tab !== activeTab ||
        payload.fen !== searchingFen ||
        !equal(payload.moves, searchingMoves) ||
        isGameOver ||
        store.getState().currentNode().fen !== currentFen
      ) {
        return;
      }
      const lines = payload.bestLines;
      startTransition(() => {
        setProgress(payload.progress);
        if (lines.length === 0) return;
        setEngineVariation((prev) => new Map(prev).set(searchKey, lines));
        if (firstEngineWithLines === engine.id || firstEngineWithLines === null) {
          setScore(lines[0].score);
        }
      });
    });
    return () => {
      active = false;
      unlisten.then((f) => f());
    };
  }, [
    activeTab,
    currentFen,
    engine.id,
    firstEngineWithLines,
    isGameOver,
    searchKey,
    searchingFen,
    searchingMoves,
    setEngineVariation,
    setProgress,
    setScore,
    settings.enabled,
    store,
  ]);

  const getBestMoves = useMemo(
    () =>
      match(engine.type)
        .with(
          "local",
          () => (fen: string, goMode: GoMode, options: EngineOptions) =>
            localGetBestMoves(engine as LocalEngine, fen, goMode, options),
        )
        .with("chessdb", () => chessdbGetBestMoves)
        .with("lichess", () => lichessGetBestMoves)
        .exhaustive(),
    [engine],
  );

  useEffect(() => {
    if (!activeTab) return;
    let active = true;
    const timer = setTimeout(() => {
      if (!settings.enabled || isGameOver) {
        if (engine.type === "local") void stopEngine(engine, activeTab);
        return;
      }

      setProgress(0);
      const options =
        settings.settings?.map((s) => ({
          name: s.name,
          value: s.value?.toString() || "",
        })) ?? [];
      getBestMoves(activeTab, settings.go, {
        moves: searchingMoves,
        fen: searchingFen,
        extraOptions: options,
      }).then((result) => {
        if (!active || !result) return;
        const [progress, lines] = result;
        setEngineVariation((prev) => new Map(prev).set(searchKey, lines));
        setProgress(progress);
      });
    }, 50);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    activeTab,
    engine,
    getBestMoves,
    isGameOver,
    searchKey,
    searchingFen,
    searchingMoves,
    setEngineVariation,
    setProgress,
    settings.enabled,
    settings.go,
    settings.settings,
  ]);
  return null;
}

export default EvalListener;
