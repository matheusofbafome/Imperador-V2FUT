import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/react';
import { Pause, RotateCcw, Sparkles } from 'lucide-react';
import { applyGuideGeometry, clearGuideGeometry } from './floating-geometry';
import { availableGuideTarget, bindGuideTarget } from './guide-target';
import { guideNeedsDock, type GuideViewport } from './guide-layout';

export interface AtenaGuideProps {
  target: HTMLElement | null;
  title: string;
  description: string;
  step: number;
  children?: ReactNode;
  onPause: () => void;
  onRetry?: () => void;
  presentation?: 'auto' | 'dock';
}

function viewport(): GuideViewport {
  const visual = window.visualViewport;
  return {
    width: Math.min(window.innerWidth, visual?.width ?? window.innerWidth),
    height: Math.min(window.innerHeight, visual?.height ?? window.innerHeight),
    offsetLeft: visual?.offsetLeft ?? 0,
    offsetTop: visual?.offsetTop ?? 0,
  };
}

function hasFixedContainingBlock(element: HTMLElement): boolean {
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const computed = getComputedStyle(ancestor);
    if (
      computed.transform !== 'none' ||
      computed.perspective !== 'none' ||
      computed.filter !== 'none' ||
      /paint|layout|strict|content/.test(computed.contain)
    )
      return true;
  }
  return false;
}

/** Non-modal help. The real controls keep ownership, focus, validation and saving. */
export function AtenaGuide({
  target,
  title,
  description,
  step,
  children,
  onPause,
  onRetry,
  presentation = 'auto',
}: AtenaGuideProps) {
  const identity = useId();
  const titleId = `${identity}-guide-title`,
    descriptionId = `${identity}-guide-description`;
  const panel = useRef<HTMLElement | null>(null);
  const pause = useRef(onPause);
  pause.current = onPause;
  const [dimensions, setDimensions] = useState<GuideViewport>({ width: 0, height: 0 });
  const [layout, setLayout] = useState<'dock' | 'measuring' | 'floating'>('dock');
  const [readyTarget, setReadyTarget] = useState<HTMLElement | null>(null);
  const currentStep = Number.isFinite(step) ? Math.min(4, Math.max(1, Math.floor(step))) : 1;

  useEffect(() => {
    const resize = () => setDimensions(viewport());
    resize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('scroll', resize);
    return () => {
      window.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('scroll', resize);
    };
  }, []);

  useLayoutEffect(() => {
    if (!target) {
      setReadyTarget(null);
      return;
    }
    const document = target.ownerDocument;
    const validate = () => setReadyTarget(availableGuideTarget(target) ? target : null);
    validate();
    // The registry owns identity. This observer only revokes a hidden/disconnected target.
    const observer = new MutationObserver(validate);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert', 'disabled', 'aria-hidden', 'class', 'style'],
    });
    return () => observer.disconnect();
  }, [target]);

  useLayoutEffect(() => {
    if (!readyTarget) return;
    return bindGuideTarget(readyTarget, descriptionId);
  }, [readyTarget, descriptionId]);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    if (
      !readyTarget ||
      presentation === 'dock' ||
      dimensions.width <= 1200 ||
      dimensions.height < 480 ||
      hasFixedContainingBlock(element)
    ) {
      setLayout('dock');
      clearGuideGeometry(element);
      return;
    }
    let active = true,
      docked = false,
      revision = 0;
    setLayout('measuring');
    const update = async () => {
      if (!active || docked || element.getAttribute('data-guide-layout') === 'dock') return;
      const expected = ++revision;
      if (!availableGuideTarget(readyTarget)) {
        setReadyTarget(null);
        return;
      }
      try {
        const point = await computePosition(readyTarget, element, {
          strategy: 'fixed',
          placement: 'right-start',
          middleware: [offset(12), flip({ padding: 12 }), shift({ padding: 12 })],
        });
        if (!active || expected !== revision) return;
        const controls = Array.from(
          readyTarget.ownerDocument.querySelectorAll<HTMLElement>(
            'input, textarea, select, button, a[href], label',
          ),
        )
          .filter(
            (control) =>
              !element.contains(control) &&
              control !== readyTarget &&
              control.getClientRects().length > 0,
          )
          .map((control) => control.getBoundingClientRect());
        const box = element.getBoundingClientRect();
        const candidate = { x: point.x, y: point.y, width: box.width, height: box.height };
        if (guideNeedsDock(candidate, readyTarget.getBoundingClientRect(), viewport(), controls)) {
          docked = true;
          clearGuideGeometry(element);
          setLayout('dock');
          return;
        }
        applyGuideGeometry(element, point.x, point.y);
        setLayout('floating');
      } catch {
        if (active) {
          docked = true;
          clearGuideGeometry(element);
          setLayout('dock');
        }
      }
    };
    const stop = autoUpdate(readyTarget, element, () => {
      void update();
    });
    const first = requestAnimationFrame(() => {
      void update();
    });
    return () => {
      active = false;
      stop();
      cancelAnimationFrame(first);
      clearGuideGeometry(element);
    };
  }, [
    readyTarget,
    presentation,
    dimensions.width,
    dimensions.height,
    dimensions.offsetLeft,
    dimensions.offsetTop,
  ]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat)
        return;
      // An existing dialog/select popup owns its own Escape interaction first.
      if (document.querySelector('[role="dialog"], dialog[open], [role="listbox"]')) return;
      event.preventDefault();
      pause.current();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);

  useLayoutEffect(() => {
    const element = panel.current;
    return () => {
      if (element?.contains(element.ownerDocument.activeElement) && target?.isConnected)
        target.focus({ preventScroll: true });
    };
  }, [target]);

  return (
    <aside
      ref={panel}
      className="engine-guide engine-host"
      aria-labelledby={titleId}
      data-guide-layout={layout}
      data-guide-state={readyTarget ? 'ready' : 'target_unavailable'}
    >
      <header className="engine-guide-header">
        <span className="engine-guide-atena">
          <Sparkles size={16} strokeWidth={1.5} aria-hidden />
          Atena
        </span>
        <span className="engine-guide-step">Passo {currentStep} de 4</span>
      </header>
      <div>
        <h2 id={titleId} className="engine-guide-title">
          {title}
        </h2>
        <p id={descriptionId} className="engine-guide-description">
          {description}
        </p>
      </div>
      <span className="engine-sr-only" role="status" aria-live="polite" aria-atomic="true">
        Atena. Passo {currentStep} de 4. {title}
      </span>
      {!readyTarget && (
        <p className="engine-guide-unavailable" role="status">
          Este controle ainda não está disponível nesta tela. Você pode tentar localizá-lo de novo
          ou pausar o guia.
        </p>
      )}
      {children != null && <div className="engine-guide-actions">{children}</div>}
      <footer className="engine-guide-footer">
        {!readyTarget && onRetry && (
          <button type="button" className="engine-guide-action" onClick={onRetry}>
            <RotateCcw size={14} strokeWidth={1.5} aria-hidden />
            Localizar controle
          </button>
        )}
        <button type="button" className="engine-guide-action" onClick={onPause}>
          <Pause size={14} strokeWidth={1.5} aria-hidden />
          Pausar guia<span className="engine-guide-key">Esc</span>
        </button>
      </footer>
    </aside>
  );
}
