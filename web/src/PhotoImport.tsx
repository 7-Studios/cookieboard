import { useEffect, useRef, useState } from "react";
import type { Color } from "chessops";
import { Camera, ImagePlus, RotateCcw } from "lucide-react";
import { readBoard, type Point } from "./photoVision";

const corners = ["superior esquerdo", "superior direito", "inferior direito", "inferior esquerdo"];

export default function PhotoImport({
  onRead,
}: {
  onRead: (placement: string, bottom: Color, detail: number[]) => void;
}) {
  const [source, setSource] = useState<string>();
  const [points, setPoints] = useState<Point[]>([]);
  const [bottom, setBottom] = useState<Color>("white");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const image = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (source) return () => URL.revokeObjectURL(source);
  }, [source]);

  function choose(file?: File) {
    if (!file) return;
    setSource(URL.createObjectURL(file));
    setPoints([]);
    setError("");
  }

  async function scan() {
    if (points.length !== 4 || !image.current || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await readBoard(image.current, points);
      onRead(result.placement, bottom, result.detail);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível ler a imagem.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="photo-import">
      <div className="actions">
        <label className="button">
          <Camera size={17} /> Tirar foto
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <label className="button">
          <ImagePlus size={17} /> Escolher imagem
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {!source && <p>Fotografe o tabuleiro inteiro de cima, com as quatro bordas visíveis.</p>}
      {source && (
        <>
          <p role="status">
            {busy
              ? "Reconhecendo as peças no dispositivo…"
              : points.length < 4
                ? "Toque no canto " + corners[points.length] + " das 64 casas."
                : "Confirme quais peças estão do lado de baixo da foto."}
          </p>
          <div
            className="photo-preview"
            onClick={(event) => {
              if (busy || points.length === 4 || !image.current?.naturalWidth) return;
              const rect = image.current.getBoundingClientRect();
              setPoints((previous) => [
                ...previous,
                {
                  x: (event.clientX - rect.left) / rect.width,
                  y: (event.clientY - rect.top) / rect.height,
                },
              ]);
            }}
          >
            <img
              ref={image}
              src={source}
              alt="Foto do tabuleiro para marcar os cantos"
              onError={() =>
                setError("Não foi possível abrir a foto. Experimente uma imagem JPEG ou PNG.")
              }
            />
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
              <polyline
                points={[...points, ...(points.length === 4 ? points.slice(0, 1) : [])]
                  .map((p) => `${p.x * 100},${p.y * 100}`)
                  .join(" ")}
              />
            </svg>
            {points.map((p, i) => (
              <span key={i} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
                {i + 1}
              </span>
            ))}
          </div>
          <div className="actions photo-controls">
            <label>
              Cor embaixo{" "}
              <select
                value={bottom}
                onChange={(e) => setBottom(e.target.value as Color)}
                disabled={busy}
              >
                <option value="white">Brancas</option>
                <option value="black">Pretas</option>
              </select>
            </label>
            <button
              title="Remarcar cantos"
              aria-label="Remarcar cantos"
              disabled={busy || points.length === 0}
              onClick={() => setPoints([])}
            >
              <RotateCcw size={18} />
            </button>
            <button
              className="primary"
              disabled={busy || points.length !== 4}
              onClick={() => void scan()}
            >
              {busy ? "Lendo foto…" : "Montar posição"}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
