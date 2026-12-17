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
  onPositioned,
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
  onPositioned?: (popover: HTMLDivElement) => void;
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
  const [focusBranchReady, setFocusBranchReady] = useState(false);
  useFocusScopeBranch(popNode);
  useEffect(() => {
    setFocusBranchReady(Boolean(popNode));
  }, [popNode]);
  const setPopoverRef = useCallback((node: HTMLDivElement | null) => {
    popRef.current = node;
    setPopNode(node);
  }, []);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width?: number;
    maxHeight?: number;
    maxWidth?: number;
    ready: boolean;
  }>({ top: -9999, left: -9999, ready: false });

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const pop = popRef.current;
    if (!anchor || !pop) return;

    const rect = anchor.getBoundingClientRect();
    const visual = window.visualViewport;
    const pad = 8;
    const gap = 7;
    const viewportLeft = visual?.offsetLeft ?? 0;
    const viewportTop = visual?.offsetTop ?? 0;
    const viewportRight = viewportLeft + (visual?.width ?? window.innerWidth);
    const viewportBottom = viewportTop + (visual?.height ?? window.innerHeight);
    const dialog = anchor.closest<HTMLElement>('[role="dialog"]');
    const usableRegion =
      dialog?.querySelector<HTMLElement>('[data-modal-scroll-body]') ?? dialog;
    const dialogRect = usableRegion?.getBoundingClientRect();
    const safeLeft = Math.max(pad, viewportLeft + pad, dialogRect?.left ?? 0);
    const safeRight = Math.min(viewportRight - pad, dialogRect?.right ?? viewportRight);
    const safeTop = Math.max(pad, viewportTop + pad, dialogRect?.top ?? 0);
    const safeBottom = Math.min(viewportBottom - pad, dialogRect?.bottom ?? viewportBottom);
    const anchorVisible =
      rect.bottom > safeTop && rect.top < safeBottom &&
      rect.right > safeLeft && rect.left < safeRight;

    if (!anchorVisible) {
      onClose();
      return;
    }

    const naturalHeight = pop.scrollHeight;
    const spaceBelow = Math.max(0, safeBottom - rect.bottom - gap);
    const spaceAbove = Math.max(0, rect.top - safeTop - gap);
    const placeBelow = spaceBelow >= naturalHeight || spaceBelow >= spaceAbove;
    const availableHeight = placeBelow ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(0, availableHeight);
    const popH = Math.min(naturalHeight, maxHeight);
    const popW = Math.min(
      Math.max(matchWidth ? rect.width : pop.scrollWidth, minWidth ?? 0),
      Math.max(0, safeRight - safeLeft),
    );
    const top = placeBelow
      ? Math.min(rect.bottom + gap, safeBottom - popH)
      : Math.max(safeTop, rect.top - gap - popH);
    const left = Math.max(
      safeLeft,
      Math.min(rect.left, safeRight - popW),
    );

    const next = {
      top,
      left,
      width: matchWidth ? popW : undefined,
      maxHeight,
      maxWidth: Math.max(0, safeRight - safeLeft),
      ready: true,
    };
    setCoords((current) =>
      current.top === next.top &&
      current.left === next.left &&
      current.width === next.width &&
      current.maxHeight === next.maxHeight &&
      current.maxWidth === next.maxWidth &&
      current.ready
        ? current
        : next,
    );
  }, [anchorRef, matchWidth, minWidth, onClose]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords((c) => (c.ready ? { ...c, ready: false } : c));
      return;
    }
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    const anchor = anchorRef.current;
    const pop = popRef.current;
    let observerRaf = 0;
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          window.cancelAnimationFrame(observerRaf);
          observerRaf = window.requestAnimationFrame(updatePosition);
        })
      : null;
    if (anchor) observer?.observe(anchor);
    if (pop) observer?.observe(pop);
    const dialogBody = anchor?.closest<HTMLElement>('[role="dialog"]')
      ?.querySelector<HTMLElement>('[data-modal-scroll-body]');
    if (dialogBody) observer?.observe(dialogBody);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.visualViewport?.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('scroll', updatePosition);
    return () => {
      window.cancelAnimationFrame(raf);
      window.cancelAnimationFrame(observerRaf);
      observer?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('scroll', updatePosition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || !coords.ready || !focusBranchReady) return;
    const popover = popRef.current;
    if (popover) onPositioned?.(popover);
  }, [
    open,
    coords.ready,
    coords.top,
    coords.left,
    coords.width,
    coords.maxHeight,
    coords.maxWidth,
    focusBranchReady,
    onPositioned,
  ]);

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
        minWidth: coords.maxWidth === undefined ? minWidth : Math.min(minWidth ?? 0, coords.maxWidth),
        maxWidth: coords.maxWidth,
        maxHeight: coords.maxHeight,
        overflowY: 'auto',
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
