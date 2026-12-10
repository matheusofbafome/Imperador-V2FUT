/** The only style adapter: finite Floating UI coordinates, never presentation values. */
export function applyGuideGeometry(element: HTMLElement, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError('A posição do guia precisa ser finita.');
  }
  element.style.setProperty('--guide-x', `${Math.round(x)}px`);
  element.style.setProperty('--guide-y', `${Math.round(y)}px`);
}

export function clearGuideGeometry(element: HTMLElement): void {
  element.style.removeProperty('--guide-x');
  element.style.removeProperty('--guide-y');
}
