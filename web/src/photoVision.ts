export type Point = { x: number; y: number };

const SIZE = 644;
const SYMBOLS = ".PNBRQKpnbrqk";
const MODEL =
    "https://media.githubusercontent.com/media/lichess-org/lila/6e92cddbc0821951df5fa7f1b6104bef78e87096/public/lifat/vision/chessq-lite-v4-int8.onnx";
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
let loading: ReturnType<typeof loadModel> | undefined;

async function loadModel() {
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(MODEL, { executionProviders: ["wasm"] });
    return { ort, session };
}

function rectify(image: HTMLImageElement, corners: Point[]) {
    const input = document.createElement("canvas");
    const scale = Math.min(1, 2000 / Math.max(image.naturalWidth, image.naturalHeight));
    input.width = Math.max(1, Math.round(image.naturalWidth * scale));
    input.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = input.getContext("2d")!;
    ctx.drawImage(image, 0, 0, input.width, input.height);
    const pixels = ctx.getImageData(0, 0, input.width, input.height).data;
    const [a, b, c, d] = corners;
    const dx = b.x - c.x;
    const dy = b.y - c.y;
    const ex = d.x - c.x;
    const ey = d.y - c.y;
    const px = a.x - b.x + c.x - d.x;
    const py = a.y - b.y + c.y - d.y;
    const area = dx * ey - ex * dy;
    const turns = corners.map((p, i) => {
        const q = corners[(i + 1) % 4];
        const r = corners[(i + 2) % 4];
        return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
    });
    if (turns.some((value) => value < 0.0005))
        throw new Error("Marque os quatro cantos na ordem indicada.");
    const g = (px * ey - ex * py) / area;
    const h = (dx * py - px * dy) / area;
    const data = new Float32Array(3 * SIZE * SIZE);
    const gray = new Uint8Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const u = (x + 0.5) / SIZE;
            const v = (y + 0.5) / SIZE;
            const w = 1 + g * u + h * v;
            const sx = ((b.x * (1 + g) - a.x) * u + (d.x * (1 + h) - a.x) * v + a.x) / w;
            const sy = ((b.y * (1 + g) - a.y) * u + (d.y * (1 + h) - a.y) * v + a.y) / w;
            const ix = Math.max(0, Math.min(input.width - 1, Math.floor(sx * input.width)));
            const iy = Math.max(0, Math.min(input.height - 1, Math.floor(sy * input.height)));
            const offset = (iy * input.width + ix) * 4;
            const index = y * SIZE + x;
            for (let channel = 0; channel < 3; channel++)
                data[channel * SIZE * SIZE + index] =
                    (pixels[offset + channel] / 255 - MEAN[channel]) / STD[channel];
            gray[index] = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3;
        }
    }
    const cell = SIZE / 8;
    const detail = Array.from({ length: 64 }, (_, square) => {
        const left = Math.round(((square % 8) + 0.22) * cell);
        const top = Math.round((7 - Math.floor(square / 8) + 0.22) * cell);
        const span = Math.floor(cell * 0.56);
        let sum = 0;
        let count = 0;
        for (let y = top; y < top + span; y += 3) {
            for (let x = left; x < left + span; x += 3) {
                const i = y * SIZE + x;
                sum +=
                    3 * (Math.abs(gray[i] - gray[i + 3]) + Math.abs(gray[i] - gray[i + 3 * SIZE]));
                count++;
            }
        }
        return sum / count;
    });
    return { data, detail };
}

export async function readBoard(image: HTMLImageElement, corners: Point[]) {
    const { data, detail } = rectify(image, corners);
    loading ??= loadModel().catch((error) => {
        loading = undefined;
        throw error;
    });
    const { ort, session } = await loading;
    const result = await session.run({
        [session.inputNames[0]]: new ort.Tensor("float32", data, [1, 3, SIZE, SIZE]),
    });
    const logits = result[session.outputNames[0]].data;
    if (logits.length !== 64 * 13 || !(logits instanceof Float32Array))
        throw new Error("Resposta inválida do reconhecedor.");
    const rows = Array.from({ length: 8 }, (_, rank) => {
        let row = "";
        for (let file = 0; file < 8; file++) {
            const start = (rank * 8 + file) * 13;
            let best = 0;
            for (let piece = 1; piece < 13; piece++)
                if (logits[start + piece] > logits[start + best]) best = piece;
            row += SYMBOLS[best];
        }
        return row.replace(/\.+/g, (empties) => String(empties.length));
    });
    return { placement: rows.join("/"), detail };
}
