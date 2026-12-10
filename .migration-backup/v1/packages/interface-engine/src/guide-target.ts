/** Add only our description token and preserve descriptions maintained by the real field. */
export function bindGuideTarget(target: HTMLElement, descriptionId: string): () => void {
  const previousMarker = target.getAttribute('data-guide-active');
  const descriptions = (target.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  const addedDescription = !descriptions.includes(descriptionId);
  if (addedDescription)
    target.setAttribute('aria-describedby', [...descriptions, descriptionId].join(' '));
  target.setAttribute('data-guide-active', descriptionId);
  return () => {
    if (target.getAttribute('data-guide-active') === descriptionId) {
      if (previousMarker === null) target.removeAttribute('data-guide-active');
      else target.setAttribute('data-guide-active', previousMarker);
    }
    if (addedDescription) {
      const current = (target.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id && id !== descriptionId);
      if (current.length) target.setAttribute('aria-describedby', current.join(' '));
      else target.removeAttribute('aria-describedby');
    }
  };
}

export function availableGuideTarget(target: HTMLElement | null): target is HTMLElement {
  if (!target?.isConnected || !target.getClientRects().length) return false;
  if (target.closest('[hidden], [inert], [aria-hidden="true"]') || target.matches(':disabled'))
    return false;
  const view = target.ownerDocument.defaultView;
  if (!view) return false;
  const computed = view.getComputedStyle(target);
  return (
    computed.visibility !== 'hidden' &&
    computed.visibility !== 'collapse' &&
    computed.display !== 'none'
  );
}
