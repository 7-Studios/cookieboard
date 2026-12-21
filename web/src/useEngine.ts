import { useEffect, useRef, useState } from "react";

type Request = { key: string; command: string; time: number };
export type Evaluation = {
    key: string;
    depth: number;
    nodes: number;
    value: number;
    mate: boolean;
    pv: string[];
};

export function useEngine(request: Request | null) {
    const [result, setResult] = useState<Evaluation | null>(null);
    const [error, setError] = useState("");
    const engine = useRef<{ set: (next: Request | null) => void } | null>(null);
    const enabled = request !== null;

    useEffect(() => {
        if (!enabled) return;
        let worker: Worker;
        try {
            worker = new Worker("/engine/stockfish-19-lite-single.js");
        } catch {
            setError("Não foi possível carregar o Stockfish.");
            return;
        }
        let ready = false;
        let desired: Request | null = null;
        let active: Request | null = null;
        let stopping = false;

        function search() {
            if (!ready || active || !desired) return;
            active = desired;
            worker.postMessage(active.command);
            worker.postMessage("go movetime " + active.time);
        }

        engine.current = {
            set(next) {
                if (desired?.key === next?.key) return;
                desired = next;
                if (active && !stopping) {
                    stopping = true;
                    worker.postMessage("stop");
                }
                search();
            },
        };
        worker.onmessage = ({ data }: MessageEvent<string>) => {
            for (const line of String(data).split("\n")) {
                if (line === "uciok") {
                    worker.postMessage("isready");
                } else if (line === "readyok") {
                    ready = true;
                    search();
                } else if (line.startsWith("bestmove")) {
                    active = null;
                    if (stopping) {
                        stopping = false;
                        search();
                    }
                } else if (active && !stopping) {
                    const info = /^info depth (\d+).*?\bscore (cp|mate) (-?\d+).*?\bpv (\S.*)/.exec(
                        line,
                    );
                    if (info)
                        setResult({
                            key: active.key,
                            depth: Number(info[1]),
                            nodes: Number(line.match(/\bnodes (\d+)/)?.[1] ?? 0),
                            mate: info[2] === "mate",
                            value: Number(info[3]),
                            pv: info[4].trim().split(/\s+/),
                        });
                }
            }
        };
        worker.onerror = () =>
            setError("O Stockfish falhou ao iniciar. Confira a conexão e tente novamente.");
        worker.postMessage("uci");
        return () => {
            engine.current = null;
            worker.terminate();
        };
    }, [enabled]);

    useEffect(() => {
        engine.current?.set(request);
    }, [request]);

    return { result: result?.key === request?.key ? result : null, error: enabled ? error : "" };
}
