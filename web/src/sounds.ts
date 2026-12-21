import move from "../../assets/packs/sounds/Default/move-self.mp3";
import capture from "../../assets/packs/sounds/Default/capture.mp3";
import castle from "../../assets/packs/sounds/Default/castle.mp3";
import promote from "../../assets/packs/sounds/Default/promote.mp3";
import check from "../../assets/packs/sounds/Default/move-check.mp3";
import end from "../../assets/packs/sounds/Default/game-end.webm";

const audio = new Audio();
export function sound(san: string, finished: boolean) {
    audio.src =
        finished && audio.canPlayType("audio/webm")
            ? end
            : /[+#]/.test(san)
              ? check
              : san.includes("=")
                ? promote
                : san.startsWith("O-O")
                  ? castle
                  : san.includes("x")
                    ? capture
                    : move;
    void audio.play().catch(() => {});
}
