/**
 * The rectangle to copy from a frame for a region of its visible picture. copyTo's rect counts from the
 * frame's coded (full sensor) area, not its visible area: a phone that crops its 4:3 sensor to 16:9 sends
 * 1280 x 960 frames whose visible 1280 x 720 starts 120 rows down, and without the offset every spot was
 * found 120 rows low (2026-12-29: zero shots on the center dot logged at 0.87 of the picture height, not
 * 0.5, while Find corners, which draws the frame and so keeps to the visible area, was right).
 */
export function copyRect(visible: { x: number; y: number } | null | undefined, r: { x: number; y: number; w: number; h: number }) {
  return { x: (visible?.x ?? 0) + r.x, y: (visible?.y ?? 0) + r.y, width: r.w, height: r.h };
}
