import { CanvasTexture, SRGBColorSpace } from "three";
import type { CrystalTone } from "./crystal-orb";

const SIZE = 512;
const GRID_LINES = 9;

const COLORS = {
  "dark-bg": { glow: ["#5c5c5c", "#3a3a3a", "#1a1a1a"], lines: "rgba(255, 255, 255, 0.14)" },
  "light-bg": { glow: ["#ffffff", "#f5f5f5", "#a3a3a3"], lines: "rgba(0, 0, 0, 0.5)" },
} as const;

/**
 * What the glass refracts: a soft glow with thin lines. It is only drawn into the
 * refraction buffer, so it shows up bent inside the crystal and never on the page itself.
 */
export function createGlassBackdrop(tone: CrystalTone): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const { glow: stops, lines } = COLORS[tone];
    const glow = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE * 0.7);
    stops.forEach((color, i) => glow.addColorStop(i / 2, color));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, SIZE, SIZE);

    ctx.strokeStyle = lines;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 1; i < GRID_LINES; i++) {
      const at = (SIZE * i) / GRID_LINES;
      ctx.moveTo(at, 0);
      ctx.lineTo(at, SIZE);
      ctx.moveTo(0, at);
      ctx.lineTo(SIZE, at);
    }
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
