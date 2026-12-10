interface InertLease {
  count: number;
  original: string | null;
}
const leases = new WeakMap<Element, InertLease>();

/** Native inert owns a separate counter from Radix's aria-hidden implementation. */
export function isolateOutside(content: HTMLElement): () => void {
  const outside = new Set<Element>();
  let branch: Element = content;
  while (branch.parentElement) {
    const parent = branch.parentElement;
    for (const sibling of parent.children)
      if (sibling !== branch && !['SCRIPT', 'STYLE', 'LINK'].includes(sibling.tagName))
        outside.add(sibling);
    if (parent === content.ownerDocument.body) break;
    branch = parent;
  }
  for (const element of outside) {
    const existing = leases.get(element);
    if (existing) existing.count++;
    else {
      leases.set(element, { count: 1, original: element.getAttribute('inert') });
      element.setAttribute('inert', '');
    }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const element of outside) {
      const lease = leases.get(element);
      if (!lease || --lease.count > 0) continue;
      if (lease.original === null) element.removeAttribute('inert');
      else element.setAttribute('inert', lease.original);
      leases.delete(element);
    }
  };
}
