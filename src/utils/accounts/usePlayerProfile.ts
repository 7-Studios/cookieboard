import { useMemo, useState, useRef, useEffect } from "react";
import { fetch as http } from "@tauri-apps/plugin-http";
import {
    ImportFailure,
    loadOpponent,
    type Failure,
    type Opponent,
    type Site,
    type TrainingLine,
} from "./opponent";
import useSWR from "swr";
import { commands } from "@/bindings";
import { profileSample, selectProfileGames, type ProfileLimit } from "./profile";
import { checked } from "@/utils/reports/archive";
import { reportAccuracies, type Accuracy } from "./accuracy";
import { accountGames, groups } from "./stats";
import { useAccountGames } from "./useAccountGames";

export function usePlayerProfile(enabled: boolean) {
    const [file, setFile] = useState("");
    const [speed, setSpeed] = useState("all");
    const [limit, setLimit] = useState<ProfileLimit>("year");
    const [until, setUntil] = useState("");
    const [preparing, setPreparing] = useState(false);
    const [site, changeSite] = useState<Site>("Chess.com");
    const [name, changeName] = useState("");
    const [opponent, setOpponent] = useState<Opponent>();
    const [failure, setFailure] = useState<Failure>();
    const [searching, setSearching] = useState(false);
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);
    function reset() {
        active.current?.abort();
        setFailure(undefined);
        setOpponent(undefined);
        setSearching(false);
        setSpeed("all");
        setUntil("");
    }
    async function search() {
        reset();
        const task = new AbortController();
        active.current = task;
        setSearching(true);
        try {
            const found = await loadOpponent(site, name, task.signal, http);
            if (!task.signal.aborted) setOpponent(found);
        } catch (e) {
            if (!task.signal.aborted) setFailure(e instanceof ImportFailure ? e.reason : "network");
        } finally {
            if (!task.signal.aborted) setSearching(false);
        }
    }
    const sources = useAccountGames(undefined, enabled && !preparing, true);
    const source = preparing
        ? opponent
        : (sources.data?.find((s) => s.file === file) ?? sources.data?.[0]);
    const games = useMemo(
        () => (source ? accountGames([source]).filter((g) => g.report_hash) : []),
        [source],
    );
    const speeds = useMemo(() => [...new Set(games.map((g) => g.speed))], [games]);
    const [year] = useState(() => new Date().getFullYear());
    const selected = useMemo(
        () => selectProfileGames(games, speed, until, limit, year),
        [games, speed, limit, until, year],
    );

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
    const model = useSWR(
        enabled && source && selected.length && moveLines
            ? [
                  "playerProfile",
                  preparing ? opponent?.lines : null,
                  source.file,
                  selected.map((g) => [g.report_hash, g.is_player_white, g.at]),
                  source.player,
              ]
            : null,
        async () => {
            const scores = preparing
                ? new Map<string, Accuracy>()
                : await reportAccuracies(selected).catch(() => new Map<string, Accuracy>());
            const samples = selected.flatMap((game) => {
                const line = moveLines!.get(game.report_hash!);
                return line ? [profileSample(game, line, scores.get(game.report_hash!))] : [];
            });
            return checked(await commands.buildPlayerProfile(samples));
        },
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
    const error = (!preparing && (sources.error || lines.error)) || model.error;
    const loading =
        (preparing ? searching : sources.isLoading || lines.isLoading) || model.isLoading;
    const profile = !error && !loading ? model.data : undefined;
    return {
        source,
        sources: sources.data ?? [],
        preparing,
        opponent,
        site,
        name,
        search,
        failure,
        searching,
        selected,
        setName: (next: string) => {
            reset();
            changeName(next);
        },
        setSite: (next: Site) => {
            reset();
            changeSite(next);
        },
        prepare: (next: boolean) => {
            if (next === preparing) return;
            if (!next && searching) reset();
            setPreparing(next);
            setLimit(next ? 500 : "year");
            setSpeed("all");
            setUntil("");
        },
        speed,
        speeds,
        setSpeed,
        limit,
        setLimit: (value: ProfileLimit) => {
            if (value === "year" && until < year + "-01-01") setUntil("");
            setLimit(value);
        },
        year,
        until,
        setUntil,
        setFile: (value: string) => {
            setFile(value);
            setSpeed("all");
        },
        profile,
        openings,
        error,
        loading,
        updating: model.isValidating,
        refresh: async () => {
            await sources.mutate();
            await sources.refreshStats();
            await lines.mutate();
            await model.mutate();
        },
        first: selected[0]?.date,
        last: selected.at(-1)?.date,
        total: (profile?.whiteGames ?? 0) + (profile?.blackGames ?? 0),
    };
}

export type ProfileSetup = ReturnType<typeof usePlayerProfile> & {
    trainLine?: (line: TrainingLine) => void;
};
