export interface GuideRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface GuideViewport {
  width: number;
  height: number;
  offsetLeft?: number;
  offsetTop?: number;
}

export function rectanglesOverlap(first: GuideRect, second: GuideRect, gap = 0): boolean {
  return (
    first.x < second.x + second.width + gap &&
    first.x + first.width + gap > second.x &&
    first.y < second.y + second.height + gap &&
    first.y + first.height + gap > second.y
  );
}

/** A dock in normal flow is the safe fallback for zoom, tight viewports or covered controls. */
export function guideNeedsDock(
  candidate: GuideRect,
  target: GuideRect,
  viewport: GuideViewport,
  controls: readonly GuideRect[] = [],
): boolean {
  const values = [
    candidate.x,
    candidate.y,
    candidate.width,
    candidate.height,
    target.x,
    target.y,
    target.width,
    target.height,
    viewport.width,
    viewport.height,
  ];
  if (
    values.some((value) => !Number.isFinite(value)) ||
    candidate.width <= 0 ||
    candidate.height <= 0 ||
    target.width <= 0 ||
    target.height <= 0
  )
    return true;
  if (viewport.width <= 1200 || viewport.height < 480) return true;
  const left = viewport.offsetLeft ?? 0,
    top = viewport.offsetTop ?? 0;
  if (
    candidate.x < left + 12 ||
    candidate.y < top + 12 ||
    candidate.x + candidate.width > left + viewport.width - 12 ||
    candidate.y + candidate.height > top + viewport.height - 12
  )
    return true;
  if (
    target.x + target.width <= left ||
    target.y + target.height <= top ||
    target.x >= left + viewport.width ||
    target.y >= top + viewport.height
  )
    return true;
  if (rectanglesOverlap(candidate, target, 4)) return true;
  return controls.some(
    (control) =>
      control.width > 0 && control.height > 0 && rectanglesOverlap(candidate, control, 4),
  );
}
