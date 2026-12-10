export interface SparklinePoint {
  readonly index: number;
  readonly value: number;
  readonly x: number;
  readonly y: number;
}

export interface SparklineGeometry {
  readonly width: number;
  readonly height: number;
  readonly segments: readonly (readonly SparklinePoint[])[];
  readonly finiteCount: number;
  readonly missingCount: number;
}

const width = 112;
const height = 32;
const inset = 2;

/** Local geometry only. Original indices keep missing samples visible as gaps. */
export function createSparkline(values: readonly (number | null)[]): SparklineGeometry {
  let scale = 0;
  let finiteCount = 0;
  for (const value of values) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    finiteCount++;
    scale = Math.max(scale, Math.abs(value));
  }

  // Normalize before subtracting so opposite extreme finite values do not overflow.
  const divisor = scale || 1;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const normalized = value / divisor;
    min = Math.min(min, normalized);
    max = Math.max(max, normalized);
  }

  const segments: SparklinePoint[][] = [];
  let segment: SparklinePoint[] | undefined;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      segment = undefined;
      continue;
    }
    if (!segment) {
      segment = [];
      segments.push(segment);
    }
    const ratio = min === max ? 0.5 : (value / divisor - min) / (max - min);
    segment.push({
      index,
      value,
      x:
        values.length === 1
          ? width / 2
          : inset + (index / (values.length - 1)) * (width - 2 * inset),
      y: inset + (1 - ratio) * (height - 2 * inset),
    });
  }

  return { width, height, segments, finiteCount, missingCount: values.length - finiteCount };
}

/** Supplies a textual equivalent without inferring dates, missing values or performance. */
export function describeSparkline(values: readonly (number | null)[]): string {
  if (!values.length) return 'Nenhuma amostra informada.';
  const formatted = values.map((value) =>
    typeof value === 'number' && Number.isFinite(value) ? String(value) : 'sem registro',
  );
  return `Valores na ordem apresentada: ${formatted.join('; ')}.`;
}
