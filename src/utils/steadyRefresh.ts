import { useEffect } from "react";

/** How long the screen keeps its full rate after the pointer stops. */
export const REFRESH_HOLD_MS = 400;

/**
 * On a FreeSync/G-Sync monitor the screen follows the app when it fills the screen, and
 * sometimes when it is only maximized. The board is mostly still, so few frames are drawn
 * and the monitor drops (165 Hz to about 70 Hz was measured), which makes the mouse feel
 * slow. While the pointer moves, a dot the color of the background moves with every frame,
 * so there is always a new one. It costs a compositor-only animation, and nothing at rest.
 */
export function keepRefreshRate(): () => void {
    const dot = document.createElement("div");
    dot.setAttribute("aria-hidden", "true");
    dot.dataset.cbRefresh = "";
    Object.assign(dot.style, {
        position: "fixed",
        top: "0",
        left: "0",
        width: "2px",
        height: "2px",
        background: "var(--cb-bg)",
        pointerEvents: "none",
        zIndex: "99999",
        willChange: "transform",
    });
    document.body.append(dot);
    const animation = dot.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(2px)" }],
        { duration: 200, iterations: Infinity, direction: "alternate" },
    );
    animation.pause();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const move = () => {
        if (timer === undefined) animation.play();
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = undefined;
            animation.pause();
        }, REFRESH_HOLD_MS);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
        window.removeEventListener("pointermove", move);
        clearTimeout(timer);
        animation.cancel();
        dot.remove();
    };
}

/** Windows only: macOS paces its adaptive displays by itself. */
export function useSteadyRefresh() {
    useEffect(() => {
        if (import.meta.env.VITE_PLATFORM === "win32") return keepRefreshRate();
    }, []);
}
