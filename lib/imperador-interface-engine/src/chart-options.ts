import type { ComposeOption } from 'echarts/core';
import type { LineSeriesOption } from 'echarts/charts';
import type {
  GridComponentOption,
  TooltipComponentOption,
  AriaComponentOption,
} from 'echarts/components';

export type ChartSeries = Readonly<{
  id: string;
  label: string;
  values: readonly (number | null)[];
  tone: 'accent' | 'muted';
}>;
export type ChartTheme = Readonly<{
  accent: string;
  muted: string;
  ink: string;
  secondary: string;
  border: string;
  tooltipBackground: string;
  tooltipText: string;
  font: string;
  fontSize: number;
  duration: number;
  gridOpacity: number;
  areaOpacity: number;
}>;
export type ChartInput = Readonly<{
  labels: readonly string[];
  series: readonly ChartSeries[];
  unit?: string;
  description: string;
  density?: 'default' | 'compact';
}>;
export type ImperadorChartOption = ComposeOption<
  LineSeriesOption | GridComponentOption | TooltipComponentOption | AriaComponentOption
>;

/** CSS minifiers may serialize 200ms as .2s. ECharts expects milliseconds. */
export function parseDurationMs(value: string): number {
  const match = /^(\d+(?:\.\d+)?|\.\d+)(ms|s)$/.exec(value.trim());
  if (!match) throw new Error('Duração CSS inválida. Use ms ou s.');
  const duration = Number(match[1]) * (match[2] === 's' ? 1000 : 1);
  if (!Number.isFinite(duration)) throw new Error('Duração CSS fora do intervalo.');
  return duration;
}

export function readChartTheme(element: HTMLElement): ChartTheme {
  const style = getComputedStyle(element);
  const token = (name: string) => {
    const value = style.getPropertyValue(name).trim();
    if (!value) throw new Error(`Token obrigatório ausente: ${name}`);
    return value;
  };
  const numeric = (name: string) => {
    const value = Number.parseFloat(token(name));
    if (!Number.isFinite(value) || value < 0) throw new Error(`Token numérico inválido: ${name}`);
    return value;
  };
  const opacity = numeric('--chart-grid-opacity');
  if (opacity > 1) throw new Error('Opacidade da grade fora do intervalo.');
  const areaOpacity = numeric('--chart-area-opacity');
  if (areaOpacity > 1) throw new Error('Opacidade da área fora do intervalo.');
  return {
    accent: token('--color-accent'),
    muted: token('--chart-muted'),
    ink: token('--color-ink'),
    secondary: token('--color-secondary'),
    border: token('--color-border'),
    tooltipBackground: token('--chart-tooltip-bg'),
    tooltipText: token('--chart-tooltip-text'),
    font: token('--font-mono'),
    fontSize: numeric('--chart-font-size'),
    duration: parseDurationMs(token('--motion-chart')),
    gridOpacity: opacity,
    areaOpacity,
  };
}

/** Identity is separate from labels: duplicate date labels are valid, duplicate keys are not. */
export function validateChartKeys(keys: readonly string[], labelCount: number): void {
  if (
    keys.length !== labelCount ||
    keys.some((key) => !key.trim()) ||
    new Set(keys).size !== keys.length
  )
    throw new Error('Gráfico vinculado exige uma chave única por categoria.');
}

export function linkedChartTarget(
  keys: readonly string[],
  activeKey: string | null,
  selectedKey: string | null,
) {
  const key =
    activeKey !== null && keys.includes(activeKey)
      ? activeKey
      : selectedKey !== null && keys.includes(selectedKey)
        ? selectedKey
        : null;
  return key === null ? null : { key, index: keys.indexOf(key) };
}

export function chartKeyAtPosition(keys: readonly string[], position: number): string | null {
  if (!keys.length || !Number.isFinite(position)) return null;
  return keys[Math.max(0, Math.min(keys.length - 1, Math.round(position)))] ?? null;
}

export function chartKeyboardKey(
  keys: readonly string[],
  current: string | null,
  command: string,
): string | null {
  if (!keys.length) return null;
  const index = Math.max(0, current === null ? 0 : keys.indexOf(current));
  if (command === 'Home') return keys[0];
  if (command === 'End') return keys[keys.length - 1];
  if (command === 'ArrowLeft' || command === 'ArrowDown') return keys[Math.max(0, index - 1)];
  if (command === 'ArrowRight' || command === 'ArrowUp')
    return keys[Math.min(keys.length - 1, index + 1)];
  return current;
}

export function chartPointSummary(input: ChartInput, index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= input.labels.length) return '';
  return `${input.labels[index]}. ${input.series
    .map((series) => {
      const value = series.values[index];
      return `${series.label}: ${value === null ? 'Não informado' : numberFormat.format(value)}${value !== null && input.unit ? ' ' + input.unit : ''}`;
    })
    .join('. ')}.`;
}

export function validateChartInput(input: ChartInput): void {
  if (!input.description.trim() || input.labels.some((label) => typeof label !== 'string'))
    throw new Error('Descrição e rótulos são obrigatórios.');
  const ids = new Set<string>();
  for (const series of input.series) {
    if (!series.id.trim() || !series.label.trim() || ids.has(series.id))
      throw new Error('Série sem identidade ou identidade duplicada.');
    if (!['accent', 'muted'].includes(series.tone))
      throw new Error('Tom de série não previsto no tema.');
    if (series.values.length !== input.labels.length)
      throw new Error('Série e eixo devem ter o mesmo tamanho.');
    if (
      series.values.some(
        (value) => value !== null && (typeof value !== 'number' || !Number.isFinite(value)),
      )
    )
      throw new Error('Valores devem ser números finitos ou null.');
    ids.add(series.id);
  }
}

const escapeText = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
const numberFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** HTML is assembled only from escaped labels and finite numbers; ECharts marker HTML is never used. */
export function formatChartTooltip(params: unknown, unit = ''): string {
  const items = (Array.isArray(params) ? params : [params]).filter(
    (item): item is Record<string, unknown> => !!item && typeof item === 'object',
  );
  if (!items.length) return '';
  const heading = escapeText(String(items[0].axisValueLabel ?? items[0].name ?? ''));
  const rows = items.map((item) => {
    const value = item.value;
    const formatted =
      typeof value === 'number' && Number.isFinite(value)
        ? `${numberFormat.format(value)}${unit ? ' ' + unit : ''}`
        : 'Não informado';
    return `${escapeText(String(item.seriesName ?? 'Série'))}: ${escapeText(formatted)}`;
  });
  return `<strong>${heading}</strong><br/>${rows.join('<br/>')}`;
}

export function createChartOption(
  input: ChartInput,
  theme: ChartTheme,
  reducedMotion = false,
  linkedTooltip = false,
): ImperadorChartOption {
  validateChartInput(input);
  const compact = input.density === 'compact';
  return {
    color: [theme.accent, theme.muted],
    animation: !reducedMotion,
    animationDuration: reducedMotion ? 0 : theme.duration,
    animationDurationUpdate: reducedMotion ? 0 : theme.duration,
    animationEasing: 'cubicOut',
    animationEasingUpdate: 'cubicOut',
    textStyle: { fontFamily: theme.font, fontSize: theme.fontSize, color: theme.ink },
    aria: { enabled: true, label: { description: input.description } },
    grid: { top: 16, right: 12, bottom: 12, left: 8, containLabel: true },
    tooltip: {
      transitionDuration: reducedMotion ? 0 : theme.duration / 1000,
      trigger: 'axis',
      confine: true,
      renderMode: 'html',
      showContent: !linkedTooltip,
      triggerOn: linkedTooltip ? 'none' : 'mousemove',
      backgroundColor: theme.tooltipBackground,
      borderColor: theme.tooltipBackground,
      borderWidth: 1,
      padding: compact ? 8 : 12,
      textStyle: { color: theme.tooltipText, fontFamily: theme.font, fontSize: theme.fontSize },
      extraCssText:
        'box-shadow:none;border-radius:var(--radius-sm);max-width:100%;white-space:normal;',
      formatter: (params) => formatChartTooltip(params, input.unit),
      axisPointer: { type: 'line', lineStyle: { color: theme.muted, width: 1, type: 'dashed' } },
    },
    xAxis: {
      type: 'category',
      data: [...input.labels],
      boundaryGap: false,
      axisLine: { lineStyle: { color: theme.border } },
      axisTick: { show: false },
      axisLabel: {
        color: theme.secondary,
        fontFamily: theme.font,
        fontSize: theme.fontSize,
        margin: 12,
        hideOverlap: true,
      },
    },
    yAxis: {
      type: 'value',
      min: (extent: { min: number }) => Math.min(0, extent.min),
      splitNumber: compact ? 3 : 4,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: theme.secondary,
        fontFamily: theme.font,
        fontSize: theme.fontSize,
        formatter: (value: number) => numberFormat.format(value),
      },
      splitLine: { lineStyle: { color: theme.ink, opacity: theme.gridOpacity, width: 1 } },
    },
    series: input.series.map((series) => ({
      id: series.id,
      name: series.label,
      type: 'line',
      data: [...series.values],
      connectNulls: false,
      smooth: false,
      // A value between two gaps has no segment to draw: mark it with a dot so it never vanishes.
      showSymbol: true,
      symbol: 'circle',
      symbolSize: (_value: unknown, params: { dataIndex: number }) => {
        const i = params.dataIndex,
          v = series.values;
        return v[i] !== null && (i === 0 || v[i - 1] === null) && (i === v.length - 1 || v[i + 1] === null) ? 6 : 0;
      },
      lineStyle: {
        color: series.tone === 'accent' ? theme.accent : theme.muted,
        width: series.tone === 'accent' ? 2 : 1.5,
        type: series.tone === 'muted' ? 'dashed' : 'solid',
      },
      itemStyle: { color: series.tone === 'accent' ? theme.accent : theme.muted },
      ...(series.tone === 'accent'
        ? { areaStyle: { color: theme.accent, opacity: theme.areaOpacity } }
        : {}),
      emphasis: { scale: false },
    })),
  };
}
