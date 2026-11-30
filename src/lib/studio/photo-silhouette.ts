export type ContourPoint = [number, number];

/** A convex silhouette estimate, not a recovery of occluded image data. */
export function estimateSilhouette(pixels: Uint8ClampedArray, width: number, height: number): ContourPoint[] {
  if (width < 2 || height < 2 || pixels.length !== width * height * 4) {
    throw new Error("Capture invalide.");
  }
  const corners = [0, width - 1, (height - 1) * width, width * height - 1];
  const background = [0, 1, 2].map(channel => corners.reduce((sum, i) => sum + (pixels[i * 4 + channel] ?? 0), 0) / 4);
  const transparent = corners.some(i => (pixels[i * 4 + 3] ?? 255) < 128);
  const points: ContourPoint[] = [];
  for (let y = 0; y < height; y++) {
    let first = -1, last = -1;
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const visible = (pixels[offset + 3] ?? 0) > 127;
      const contrast = Math.hypot(...background.map((v, c) => (pixels[offset + c] ?? 0) - v));
      if (visible && (transparent || contrast > 45)) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first >= 0) points.push([first / (width - 1), y / (height - 1)], [last / (width - 1), y / (height - 1)]);
  }
  const cross = (a: ContourPoint, b: ContourPoint, c: ContourPoint) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (rows: ContourPoint[]) => {
    const hull: ContourPoint[] = [];
    for (const point of rows) {
      while (hull.length >= 2) {
        const a = hull.at(-2), b = hull.at(-1);
        if (!a || !b || cross(a, b, point) > 0) break;
        hull.pop();
      }
      hull.push(point);
    }
    return hull.slice(0, -1);
  };
  const hull = [...half(points), ...half([...points].reverse())];
  if (hull.length < 3) throw new Error("Silhouette indétectable : trace au moins trois points autour de l’objet.");
  return hull;
}