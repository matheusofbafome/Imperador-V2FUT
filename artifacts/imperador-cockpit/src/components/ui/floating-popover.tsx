import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useFocusScopeBranch } from '@radix-ui/react-focus-scope';
import { createPortal } from 'react-dom';

export function FloatingPopover({
  open,
  anchorRef,
  rootRef,
  onClose,
  onEscape,
  matchWidth = false,
  minWidth,
  className,
  role,
  id,
  ariaLabel,
  ariaLabelledBy,
  children,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  rootRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onEscape?: () => void;
  matchWidth?: boolean;
  minWidth?: number;
  className?: string;
  role?: string;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: ReactNode;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const [popNode, setPopNode] = useState<HTMLDivElement | null>(null);
  useFocusScopeBranch(popNode);
  const setPopoverRef = useCallback((node: HTMLDivElement | null) => {
    popRef.current = node;
    setPopNode(node);
  }, []);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width?: number;
    ready: boolean;
  }>({ top: -9999, left: -9999, ready: false });

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const pop = popRef.current;
    if (!anchor || !pop) return;

    const rect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const gap = 6;
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const popW = matchWidth ? Math.max(rect.width, minWidth ?? 0) : Math.max(popRect.width, minWidth ?? 0);
    const popH = popRect.height;

    const spaceBelow = vh - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    const flipUp = spaceBelow < popH + gap && spaceAbove > spaceBelow;

    let top = flipUp ? rect.top - popH - gap : rect.bottom + gap;
    top = Math.max(pad, Math.min(top, vh - popH - pad));

    let left = rect.left;
    if (left + popW > vw - pad) {
      left = Math.max(pad, rect.right - popW);
    }
    left = Math.max(pad, Math.min(left, vw - popW - pad));

    setCoords({
      top,
      left,
      width: matchWidth ? Math.max(rect.width, minWidth ?? 0) : undefined,
      ready: true,
    });
  }, [anchorRef, matchWidth, minWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords((c) => (c.ready ? { ...c, ready: false } : c));
      return;
    }
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        (onEscape ?? onClose)();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose, onEscape, rootRef]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={setPopoverRef}
      id={id}
      data-floating-popover=""
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={className}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: coords.top,
        left: coords.left,
        right: 'auto',
        bottom: 'auto',
        width: coords.width,
        minWidth: minWidth,
        zIndex: 90,
        pointerEvents: 'auto',
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
