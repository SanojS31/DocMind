import { CanvasTexture, SRGBColorSpace } from "three";

const SIZE = 512;
const GRID_LINES = 9;

/**
 * What the glass refracts: a soft grey glow with thin white lines. It is only drawn into the
 * refraction buffer, so it shows up bent inside the crystal and never on the page itself.
 */
export function createGlassBackdrop(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const glow = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE * 0.7);
    glow.addColorStop(0, "#5c5c5c");
    glow.addColorStop(0.5, "#3a3a3a");
    glow.addColorStop(1, "#1a1a1a");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, SIZE, SIZE);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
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
