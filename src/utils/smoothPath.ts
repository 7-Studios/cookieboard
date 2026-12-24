type Point = [number, number];

/**
 * An SVG path through points sorted by x, as a monotone cubic curve: it is smooth
 * but never rises above or falls below the points around it.
 */
export function smoothPath(points: Point[]): string {
    if (points.length === 0) return "";
    const slope = (i: number) =>
        (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]);
    const last = points.length - 1;
    const tangent = points.map((_, i) => {
        if (last === 0) return 0;
        if (i === 0) return slope(0);
        if (i === last) return slope(last - 1);
        const a = slope(i - 1);
        const b = slope(i);
        // Harmonic mean; flat at peaks and valleys.
        return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    });
    const n = (v: number) => Number(v.toFixed(1));
    let path = `M${n(points[0][0])} ${n(points[0][1])}`;
    for (let i = 0; i < last; i++) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[i + 1];
        const h = (x1 - x0) / 3;
        path += `C${n(x0 + h)} ${n(y0 + tangent[i] * h)} ${n(x1 - h)} ${n(y1 - tangent[i + 1] * h)} ${n(x1)} ${n(y1)}`;
    }
    return path;
}
