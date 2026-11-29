const GAP = 16;
const EDGE = 8;

export function tooltipPosition({ x, y }, { width, height }, viewport) {
  const fit = (anchor, size, limit) => {
    const preferred = anchor + GAP;
    const opposite = anchor - GAP - size;
    const start = preferred + size <= limit - EDGE || opposite < EDGE ? preferred : opposite;
    return Math.max(EDGE, Math.min(start, limit - size - EDGE));
  };
  const left = fit(x, width, viewport.width);
  const top = fit(y, height, viewport.height);
  return { left, top, right: left + width, bottom: top + height };
}

export function towardTooltip(anchor, box, { x, y }) {
  const { left, top, right, bottom } = box;
  if (x >= left && x <= right && y >= top && y <= bottom) return true;
  if (x < Math.min(left, anchor.x) || x > Math.max(right, anchor.x)
    || y < Math.min(top, anchor.y) || y > Math.max(bottom, anchor.y)) return false;
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]];
  const cross = ([ax, ay], [bx, by]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const origin = [anchor.x, anchor.y];
  return corners.some((start, i) => {
    const end = corners[(i + 1) % corners.length];
    const sides = [cross(origin, start), cross(start, end), cross(end, origin)];
    return sides.every(value => value >= 0) || sides.every(value => value <= 0);
  });
}
