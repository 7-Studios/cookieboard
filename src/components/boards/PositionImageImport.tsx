import { Button, FileButton, Group, Modal, SegmentedControl, Stack, Text } from "@mantine/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { remove, writeFile } from "@tauri-apps/plugin-fs";
import type { Color } from "chessops";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { translateError } from "@/utils/backendErrors";
import { commands } from "@/bindings";
import { unwrap } from "@/utils/unwrap";

type Point = { x: number; y: number };
type Crop = { x: number; y: number; width: number; height: number };

function pointInPreview(event: PointerEvent<HTMLDivElement>): Point {
  const rect = event.currentTarget.getBoundingClientRect();
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  return {
    x: clamp((event.clientX - rect.left) / rect.width),
    y: clamp((event.clientY - rect.top) / rect.height),
  };
}

function squareDetail(pixels: ImageData): number[] {
  const { data, width } = pixels;
  const cell = width / 8;
  // Average local color changes near the center of each square. Empty
  // squares in screenshots usually have a flat fill even when highlighted.
  return Array.from({ length: 64 }, (_, square) => {
    const left = Math.round(((square % 8) + 0.22) * cell);
    const top = Math.round((7 - Math.floor(square / 8) + 0.22) * cell);
    const span = Math.floor(cell * 0.56);
    let detail = 0;
    let samples = 0;
    for (let y = top; y < top + span; y += 3) {
      for (let x = left; x < left + span; x += 3) {
        const index = (y * width + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const i = index + channel;
          detail += Math.abs(data[i] - data[i + 12]) + Math.abs(data[i] - data[i + 12 * width]);
        }
        samples++;
      }
    }
    return detail / samples;
  });
}

async function croppedImage(image: HTMLImageElement, crop: Crop) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 644;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(i18n.t("Editor.Image.Failed"));
  context.drawImage(
    image,
    crop.x * image.naturalWidth,
    crop.y * image.naturalHeight,
    crop.width * image.naturalWidth,
    crop.height * image.naturalHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error(i18n.t("Editor.Image.Failed"));
  const detail = squareDetail(context.getImageData(0, 0, canvas.width, canvas.height));
  return { png: new Uint8Array(await blob.arrayBuffer()), detail };
}

export default function PositionImageImport({
  initialOrientation,
  onClose,
  onImport,
}: {
  initialOrientation: Color;
  onClose: () => void;
  onImport: (placement: string, orientation: Color, detail: number[]) => void;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<{ name: string; url: string } | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [bottom, setBottom] = useState(initialOrientation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = useRef<HTMLImageElement>(null);
  const anchor = useRef<Point | null>(null);

  useEffect(() => {
    if (source) return () => URL.revokeObjectURL(source.url);
  }, [source]);

  const hasCrop = !!crop && crop.width > 0.01 && crop.height > 0.01;
  function selectCrop(event: PointerEvent<HTMLDivElement>) {
    const start = anchor.current;
    if (!start) return;
    const { x, y } = pointInPreview(event);
    setCrop({
      x: Math.min(x, start.x),
      y: Math.min(y, start.y),
      width: Math.abs(x - start.x),
      height: Math.abs(y - start.y),
    });
  }

  async function recognize() {
    if (!preview.current || !crop || !hasCrop || busy) return;
    setBusy(true);
    setError("");
    let path: string | undefined;
    try {
      const { png, detail } = await croppedImage(preview.current, crop);
      path = await join(await appDataDir(), `position-import-${crypto.randomUUID()}.png`);
      await writeFile(path, png);
      onImport(unwrap(await commands.recognizeChessImage(path)), bottom, detail);
    } catch (cause) {
      setError(translateError(cause));
    } finally {
      if (path) await remove(path).catch(() => {});
      setBusy(false);
    }
  }

  return (
    <Modal
      opened
      onClose={onClose}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
      title={t("Import.Image.Select")}
      size="xl"
    >
      <Stack gap="md">
        <Group>
          <FileButton
            accept="image/png,image/jpeg,image/webp,image/bmp"
            onChange={(next) => {
              if (!next) return;
              setSource({ name: next.name, url: URL.createObjectURL(next) });
              setError("");
              setCrop(null);
            }}
          >
            {(props) => (
              <Button {...props} variant="default" disabled={busy}>
                {t("Editor.Image.Choose")}
              </Button>
            )}
          </FileButton>
          {source && (
            <Text size="sm" truncate>
              {source.name}
            </Text>
          )}
        </Group>
        {source && (
          <>
            <Text size="sm" c="dimmed">
              {t("Editor.Image.Crop")}
            </Text>
            <div
              style={{
                position: "relative",
                width: "fit-content",
                maxWidth: "100%",
                margin: "auto",
                cursor: busy ? "default" : "crosshair",
                touchAction: "none",
              }}
              onPointerDown={(event) => {
                if (busy || !event.isPrimary || event.button !== 0) return;
                anchor.current = pointInPreview(event);
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={selectCrop}
              onPointerUp={(event) => {
                selectCrop(event);
                anchor.current = null;
              }}
              onLostPointerCapture={() => {
                anchor.current = null;
              }}
            >
              <img
                ref={preview}
                src={source.url}
                alt={t("Editor.Image.Preview")}
                draggable={false}
                style={{
                  display: "block",
                  maxWidth: "100%",
                  maxHeight: "44vh",
                  userSelect: "none",
                }}
                onLoad={({ currentTarget: image }) => {
                  if (!image.naturalHeight) return;
                  if (Math.abs(image.naturalWidth / image.naturalHeight - 1) < 0.01)
                    setCrop({ x: 0, y: 0, width: 1, height: 1 });
                }}
                onError={() => setError(t("Editor.Image.Invalid"))}
              />
              {crop && (
                <div
                  aria-hidden
                  style={{
                    position: "absolute",
                    pointerEvents: "none",
                    border: "2px solid white",
                    boxShadow: "inset 0 0 0 1px #242424",
                    left: `${crop.x * 100}%`,
                    top: `${crop.y * 100}%`,
                    width: `${crop.width * 100}%`,
                    height: `${crop.height * 100}%`,
                  }}
                />
              )}
            </div>
            <Stack gap={4}>
              <Text size="sm" id="position-image-orientation">
                {t("Editor.Image.Orientation")}
              </Text>
              <SegmentedControl
                aria-labelledby="position-image-orientation"
                value={bottom}
                onChange={(value) => setBottom(value as Color)}
                disabled={busy}
                data={[
                  { value: "white", label: t("Fen.White") },
                  { value: "black", label: t("Fen.Black") },
                ]}
              />
            </Stack>
          </>
        )}
        {error && (
          <Text size="sm" c="red" role="alert">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={busy}>
            {t("Common.Cancel")}
          </Button>
          <Button onClick={recognize} loading={busy} disabled={!hasCrop}>
            {t("Editor.Image.Load")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
