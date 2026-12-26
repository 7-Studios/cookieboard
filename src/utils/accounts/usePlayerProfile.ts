import { useMemo, useState } from "react";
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
    const sources = useAccountGames(undefined, enabled, true);
    const source = sources.data?.find((s) => s.file === file) ?? sources.data?.[0];
    const games = useMemo(
        () => (source ? accountGames([source]).filter((g) => g.report_hash) : []),
        [source],
    );
    const speeds = useMemo(() => [...new Set(games.map((g) => g.speed))], [games]);
    const year = new Date().getFullYear();
    const selected = useMemo(
        () => selectProfileGames(games, speed, until, limit, year),
        [games, speed, limit, until, year],
    );

    // Load move text only on the profile screen. Reuse the same lines across filters.
    const lines = useSWR(
        enabled && source && games.length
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
    const model = useSWR(
        enabled && source && selected.length && lines.data
            ? [
                  "playerProfile",
                  source.file,
                  selected.map((g) => [g.report_hash, g.is_player_white, g.at]),
                  source.player,
              ]
            : null,
        async () => {
            const scores = await reportAccuracies(selected).catch(
                () => new Map<string, Accuracy>(),
            );
            const samples = selected.flatMap((game) => {
                const line = lines.data!.get(game.report_hash!);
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
    const error = sources.error || lines.error || model.error;
    const loading = sources.isLoading || lines.isLoading || model.isLoading;
    const profile = !error && !loading ? model.data : undefined;
    return {
        source,
        sources: sources.data ?? [],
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

export type ProfileSetup = ReturnType<typeof usePlayerProfile>;
