import { fetch as http } from "@tauri-apps/plugin-http";
import { useAtom, useStore as useAtomStore } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { commands } from "@/bindings";
import { prepAtom, type PlayKind } from "@/state/training";
import { checked } from "@/utils/reports/archive";
import { reportAccuracies, type Accuracy } from "./accuracy";
import {
    ImportFailure,
    loadOpponent,
    type Failure,
    type Progress,
    type Site,
    type Stop,
} from "./opponent";
import { profileSample } from "./profile";
import { countSpeeds, type SampleSettings, selectProfileGames } from "./sample";
import { accountGames, groups } from "./stats";
import { useAccountGames } from "./useAccountGames";

/** Everything about the profile to play against: whose games, which of them, and the model. */
export function usePlayerProfile(enabled: boolean) {
    const [prep, setPrep] = useAtom(prepAtom);
    const atoms = useAtomStore();
    const { file, site, name, opponent, sample } = prep;
    const preparing = prep.kind === "scout";
    const [failure, setFailure] = useState<Failure>();
    const [progress, setProgress] = useState<Progress | null>(null);
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);

    function cancel() {
        active.current?.abort();
        active.current = null;
        setProgress(null);
    }

    /** Looks for the opponent's games. With the settings changed, the ones known are reused. */
    async function search(settings: SampleSettings = sample) {
        cancel();
        setFailure(undefined);
        const task = new AbortController();
        active.current = task;
        setProgress({ rapid: 0, blitz: 0, back: null });
        try {
            const { site, name } = atoms.get(prepAtom);
            const found = await loadOpponent(site, name, settings, task.signal, http, (p) => {
                if (!task.signal.aborted) setProgress(p);
            });
            if (!task.signal.aborted) setPrep((prev) => ({ ...prev, opponent: found }));
        } catch (e) {
            if (!task.signal.aborted) setFailure(e instanceof ImportFailure ? e.reason : "network");
        } finally {
            if (!task.signal.aborted) setProgress(null);
        }
    }

    const sources = useAccountGames(undefined, enabled && !preparing, true);
    const source = preparing
        ? (opponent ?? undefined)
        : (sources.data?.find((s) => s.file === file) ?? sources.data?.[0]);
    const games = useMemo(
        () => (source ? accountGames([source]).filter((g) => g.report_hash) : []),
        [source],
    );
    const selected = useMemo(() => selectProfileGames(games, sample), [games, sample]);

    // Load move text only on the profile screen. Reuse the same lines across filters.
    const lines = useSWR(
        enabled && !preparing && source && games.length
            ? ([
                  "profileLines",
                  source.file,
                  source.player,
                  games.length,
                  games.at(-1)?.at,
                  games.at(-1)?.report_hash,
              ] as const)
            : null,
        async ([, accountFile, player]) =>
            new Map(
                checked(await commands.analysisGames(accountFile, player)).map((g) => [
                    g.hash,
                    g.line,
                ]),
            ),
        { revalidateOnFocus: false },
    );
    const moveLines = preparing ? opponent?.lines : lines.data;
    const counts = useMemo(() => countSpeeds(selected), [selected]);
    /** The same games always have the same id: it names their positions on the Rust side. */
    const memory =
        source && selected.length
            ? [
                  source.file,
                  source.player,
                  counts.rapid,
                  counts.blitz,
                  selected[0].at,
                  selected.at(-1)!.at,
              ].join("|")
            : null;
    const model = useSWR(
        enabled && memory && moveLines ? ["playerProfile", memory] : null,
        async () => {
            const scores = preparing
                ? new Map<string, Accuracy>()
                : await reportAccuracies(selected).catch(() => new Map<string, Accuracy>());
            const samples = selected.flatMap((game) => {
                const line = moveLines!.get(game.report_hash!);
                return line ? [profileSample(game, line, scores.get(game.report_hash!))] : [];
            });
            return {
                memory: memory!,
                samples,
                profile: checked(await commands.buildPlayerProfile(samples, memory!)),
            };
        },
        // Built again on every visit: the positions may have been dropped meanwhile.
        { revalidateOnFocus: false, shouldRetryOnError: false },
    );
    const openings = useMemo(
        () =>
            [true, false].map(
                (white) =>
                    groups(
                        selected.filter((g) => g.is_player_white === white && g.opening),
                        (g) => g.opening!,
                    )[0],
            ),
        [selected],
    );
    const searching = progress !== null;
    const error = (!preparing && (sources.error || lines.error)) || model.error;
    const loading =
        (preparing ? searching && !opponent : sources.isLoading || lines.isLoading) ||
        model.isLoading;
    const built = !error && !loading ? model.data : undefined;
    const stop: Stop | undefined = preparing ? opponent?.stop : undefined;
    return {
        source,
        sources: sources.data ?? [],
        kind: prep.kind,
        preparing,
        opponent,
        site,
        name,
        search,
        cancel,
        failure,
        searching,
        progress,
        stop,
        selected,
        counts,
        sample,
        rivalWhite: prep.rivalWhite,
        setRivalWhite: (rivalWhite: boolean) => setPrep((prev) => ({ ...prev, rivalWhite })),
        setSample: (next: SampleSettings) => {
            setPrep((prev) => ({ ...prev, sample: next }));
            if (preparing && opponent) void search(next);
        },
        setName: (next: string) => {
            cancel();
            setFailure(undefined);
            setPrep((prev) => ({ ...prev, name: next }));
        },
        setSite: (next: Site) => {
            cancel();
            setFailure(undefined);
            setPrep((prev) => ({ ...prev, site: next }));
        },
        /** Back to the search, for another opponent. */
        clear: () => {
            cancel();
            setFailure(undefined);
            setPrep((prev) => ({ ...prev, opponent: null }));
        },
        setKind: (kind: PlayKind) => {
            if (kind === prep.kind) return;
            cancel();
            setFailure(undefined);
            setPrep((prev) => ({ ...prev, kind }));
        },
        setFile: (value: string) => setPrep((prev) => ({ ...prev, file: value })),
        profile: built?.profile,
        samples: built?.samples,
        memory: built?.memory,
        openings,
        error,
        loading,
        updating: model.isValidating && !model.data,
        refresh: async () => {
            await sources.mutate();
            await sources.refreshStats();
            await lines.mutate();
            await model.mutate();
        },
        first: selected[0]?.date,
        last: selected.at(-1)?.date,
        total: (built?.profile.whiteGames ?? 0) + (built?.profile.blackGames ?? 0),
    };
}

export type ProfileSetup = ReturnType<typeof usePlayerProfile>;
