import { useEffect, useId, useRef, useState } from 'react';
import {
  chartKeyboardKey,
  chartKeyAtPosition,
  chartPointSummary,
  createChartOption,
  linkedChartTarget,
  readChartTheme,
  validateChartKeys,
  type ChartInput,
} from './chart-options';
import type { LinkedInteraction } from './interaction';
import { useEngineDensity } from './density';

/** ECharts is loaded on demand (own chunk); the container keeps the final height meanwhile, so nothing shifts. */
let runtime: Promise<typeof import('./chart-runtime')> | null = null;
export const loadChartRuntime = () => (runtime ??= import('./chart-runtime'));

export type ImperadorChartProps = Omit<ChartInput, 'density'> & { interaction?: LinkedInteraction };

/** This is the only ECharts entry point. Pages supply data, never vendor options or colors. */
export function ImperadorChart(props: ImperadorChartProps) {
  const density = useEngineDensity();
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<ChartInput>({ ...props, density });
  const interaction = useRef(props.interaction);
  const keyboardKey = useRef<string | null>(null);
  const hoveredKey = useRef<string | null>(null);
  const syncInteraction = useRef<(() => void) | null>(null);
  const instructionsId = useId();
  const [keyboardStatus, setKeyboardStatus] = useState('');
  const [runtimeState, setRuntimeState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const linked = props.interaction;
  if (linked) validateChartKeys(linked.keys, props.labels.length);
  const target = linked
    ? linkedChartTarget(linked.keys, linked.activeKey, linked.selectedKey)
    : null;
  const redraw = useRef<(() => void) | null>(null);
  useEffect(() => {
    input.current = { ...props, density };
    redraw.current?.();
  }, [props.labels, props.series, props.unit, props.description, density]);
  useEffect(() => {
    const changedMode = Boolean(interaction.current) !== Boolean(props.interaction);
    interaction.current = props.interaction;
    if (changedMode) redraw.current?.();
    if (keyboardKey.current && !props.interaction?.keys.includes(keyboardKey.current)) {
      keyboardKey.current = null;
      setKeyboardStatus('');
    }
    syncInteraction.current?.();
  }, [props.interaction]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let teardown: (() => void) | null = null;
    void loadChartRuntime().then(
      ({ init }) => {
        if (cancelled) return;
        teardown = mount(element, init);
        setRuntimeState('ready');
      },
      () => {
        if (!cancelled) setRuntimeState('failed');
      },
    );
    return () => {
      cancelled = true;
      teardown?.();
    };
  }, []);
  function mount(element: HTMLDivElement, init: typeof import('./chart-runtime').init) {
    const chart = init(element, undefined, { renderer: 'svg' });
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      if (chart.isDisposed()) return;
      const current = interaction.current;
      const point = current
        ? linkedChartTarget(current.keys, current.activeKey, current.selectedKey)
        : null;
      chart.dispatchAction({ type: 'downplay' }, { silent: true });
      if (!point || point.index >= input.current.labels.length) {
        chart.dispatchAction({ type: 'hideTip' }, { silent: true });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' }, { silent: true });
        return;
      }
      input.current.series.forEach((series, seriesIndex) => {
        // Missing values never receive fabricated points; their category remains inspectable.
        if (series.values[point.index] !== null)
          chart.dispatchAction(
            { type: 'highlight', seriesIndex, dataIndex: point.index },
            { silent: true },
          );
      });
      const seriesIndex = Math.max(
        0,
        input.current.series.findIndex((series) => series.values[point.index] !== null),
      );
      chart.dispatchAction(
        { type: 'showTip', seriesIndex, dataIndex: point.index },
        { silent: true },
      );
      const x = chart.convertToPixel({ xAxisIndex: 0 }, point.index);
      if (typeof x === 'number' && Number.isFinite(x))
        chart.dispatchAction(
          { type: 'updateAxisPointer', x, y: chart.getHeight() / 2 },
          { silent: true },
        );
    };
    const render = () => {
      if (chart.isDisposed()) return;
      chart.setOption(
        createChartOption(
          input.current,
          readChartTheme(element),
          motion.matches,
          Boolean(interaction.current),
        ),
        {
          replaceMerge: ['series'],
        },
      );
      sync();
    };
    const keyAtEvent = (event: { offsetX: number; offsetY: number }) => {
      const current = interaction.current;
      if (!current || !chart.containPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY]))
        return null;
      const point = chart.convertFromPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY]);
      return chartKeyAtPosition(current.keys, Array.isArray(point) ? Number(point[0]) : NaN);
    };
    const pointerMove = (event: { offsetX: number; offsetY: number }) => {
      const key = keyAtEvent(event);
      if (key === hoveredKey.current) return;
      hoveredKey.current = key;
      interaction.current?.onHover(key);
    };
    const pointerLeave = () => {
      hoveredKey.current = null;
      interaction.current?.onHover(null);
    };
    const pointerSelect = (event: { offsetX: number; offsetY: number }) => {
      const key = keyAtEvent(event),
        current = interaction.current;
      if (key && current) current.onSelect(current.selectedKey === key ? null : key);
    };
    // Only physical pointer events are observed. Programmatic actions never feed back into React.
    const renderer = chart.getZr();
    renderer.on('mousemove', pointerMove);
    renderer.on('globalout', pointerLeave);
    renderer.on('click', pointerSelect);
    redraw.current = render;
    syncInteraction.current = sync;
    render();
    const observer = new ResizeObserver(() => {
      if (!chart.isDisposed()) {
        chart.resize();
        sync();
      }
    });
    observer.observe(element);
    motion.addEventListener('change', render);
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) render();
    });
    return () => {
      active = false;
      observer.disconnect();
      motion.removeEventListener('change', render);
      renderer.off('mousemove', pointerMove);
      renderer.off('globalout', pointerLeave);
      renderer.off('click', pointerSelect);
      redraw.current = null;
      syncInteraction.current = null;
      chart.dispose();
    };
  }
  const focusKey = (key: string | null) => {
    if (!linked || key === null) return;
    keyboardKey.current = key;
    linked.onFocus(key);
    setKeyboardStatus(chartPointSummary(props, linked.keys.indexOf(key)));
  };
  return (
    <div
      className="im-chart-frame"
      onMouseLeave={() => {
        hoveredKey.current = null;
        linked?.onHover(null);
      }}
    >
      <div
        className="im-chart"
        data-density={density}
        data-chart-state={runtimeState}
        aria-busy={runtimeState === 'loading' || undefined}
        ref={container}
        role={linked ? 'group' : 'img'}
        aria-roledescription={linked ? 'gráfico interativo' : undefined}
        aria-label={props.description}
        aria-describedby={linked ? instructionsId : undefined}
        tabIndex={linked ? 0 : undefined}
        onFocus={() => focusKey(target?.key ?? linked?.keys[0] ?? null)}
        onBlur={() => {
          linked?.onFocus(null);
          setKeyboardStatus('');
        }}
        onKeyDown={(event) => {
          if (!linked || !linked.keys.length) return;
          const current =
            keyboardKey.current && linked.keys.includes(keyboardKey.current)
              ? keyboardKey.current
              : (target?.key ?? linked.keys[0]);
          if (
            ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
          ) {
            event.preventDefault();
            linked.onHover(null);
            focusKey(chartKeyboardKey(linked.keys, current, event.key));
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) {
              const next = linked.selectedKey === current ? null : current;
              linked.onSelect(next);
              setKeyboardStatus(
                `${chartPointSummary(props, linked.keys.indexOf(current))} ${next ? 'Selecionada.' : 'Seleção removida.'}`,
              );
            }
          } else if (event.key === 'Escape') {
            event.preventDefault();
            linked.onSelect(null);
            setKeyboardStatus('Seleção removida.');
          }
        }}
      />
      {runtimeState === 'failed' && (
        <p className="im-chart-fallback" role="status">
          Não foi possível carregar o gráfico. Os mesmos valores estão na tabela.
        </p>
      )}
      {linked && (
        <>
          <p id={instructionsId} className="im-chart-sr">
            Use as setas para percorrer os registros, Home e End para os extremos, Enter ou Espaço
            para selecionar e Escape para limpar a seleção. Os mesmos valores estão na tabela.
          </p>
          <span className="im-chart-sr" role="status" aria-live="polite">
            {keyboardStatus}
          </span>
        </>
      )}
      {target && (
        <div className="im-chart-linked-tooltip" aria-hidden="true" data-chart-key={target.key}>
          <strong>{props.labels[target.index]}</strong>
          {props.series.map((series) => (
            <div key={series.id}>
              <span>{series.label}</span>
              <span>
                {series.values[target.index] === null
                  ? 'Não informado'
                  : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(series.values[target.index]!)}${props.unit ? ' ' + props.unit : ''}`}
              </span>
            </div>
          ))}
          {linked?.selectedKey === target.key && <small>Selecionada</small>}
        </div>
      )}
    </div>
  );
}

export type { ChartSeries } from './chart-options';
