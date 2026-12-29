import { useEffect, useState } from "react";

/** The time, updated often enough for a countdown while `running`. */
export function useNow(running: boolean, every = 200) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!running) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), every);
        return () => clearInterval(timer);
    }, [running, every]);
    return now;
}
