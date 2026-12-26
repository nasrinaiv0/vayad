/** A logo as a fine drawing: a line wherever neighbouring colours differ. A solid logo is one big block when filled,
 * but always has lines. design_art.py and LogoMark.swift do the same; contracts/templates/logo-lines.json is the shared case. */
const DRAWN = 256, ROOM = 2, QUIET = 36, GAIN = 3;

/** How strong the line is at each dot, from 0 to 255. `data` holds red, green, blue and opacity. */
export function edges(data: ArrayLike<number>, width: number, height: number): Uint8ClampedArray {
  const lines = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let apart = 0;
    for (let part = 0; part < 3; part++) {
      let low = 255, high = 0;
      for (let near = Math.max(0, y - 1); near <= Math.min(height - 1, y + 1); near++) {
        for (let at = Math.max(0, x - 1); at <= Math.min(width - 1, x + 1); at++) {
          const value = data[(near * width + at) * 4 + part] ?? 0;
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
      }
      apart = Math.max(apart, high - low);
    }
    lines[y * width + x] = (apart - QUIET) * GAIN;
  }
  return lines;
}

/** Draws the part of the picture that holds the logo as white lines, ready for tinting. */
export function engrave(source: CanvasImageSource, area: {left: number; top: number; width: number; height: number}, light: boolean): HTMLCanvasElement | null {
  const scale = DRAWN / Math.max(area.width, area.height);
  const width = Math.max(1, Math.round(area.width * scale)), height = Math.max(1, Math.round(area.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width + 2 * ROOM;
  canvas.height = height + 2 * ROOM;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) return null;
  context.fillStyle = light ? '#000' : '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, area.left, area.top, area.width, area.height, ROOM, ROOM, width, height);
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  edges(picture.data, canvas.width, canvas.height).forEach((value, dot) => picture.data.set([255, 255, 255, value], dot * 4));
  context.putImageData(picture, 0, 0);
  return canvas;
}
