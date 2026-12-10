import { useId } from 'react';
import { createSparkline, describeSparkline } from './sparkline';

export interface StatBlockProps {
  label: string;
  value: string;
  /** 'text' renders a textual state (e.g. "Cabe no dia") in Inter instead of tabular mono. */
  valueKind?: 'number' | 'text';
  detail?: string;
  trend?: string;
  indicator?: {
    value: string;
    label: string;
    tone?: 'neutral' | 'accent';
  };
  sparkline?: {
    values: readonly (number | null)[];
    description: string;
  };
}

export function StatBlock({
  label,
  value,
  valueKind = 'number',
  detail,
  trend,
  indicator,
  sparkline,
}: StatBlockProps) {
  const identity = useId();
  const geometry = sparkline ? createSparkline(sparkline.values) : null;
  const tone = indicator?.tone ?? 'neutral';
  return (
    <div className="engine-stat">
      <div className="engine-stat-summary">
        <dl>
          <dt>{label}</dt>
          <dd data-value-kind={valueKind}>{value.trim() ? value : 'Não informado'}</dd>
        </dl>
        {sparkline && geometry && (
          <svg
            className="engine-stat-sparkline"
            data-tone={tone}
            viewBox={`0 0 ${geometry.width} ${geometry.height}`}
            role="img"
            aria-labelledby={`${identity}-title ${identity}-description`}
            focusable="false"
          >
            <title id={`${identity}-title`}>{`Evolução de ${label}`}</title>
            <desc id={`${identity}-description`}>
              {sparkline.description} {describeSparkline(sparkline.values)}
            </desc>
            {!geometry.finiteCount && (
              <text
                x={geometry.width / 2}
                y={geometry.height / 2}
                dominantBaseline="middle"
                textAnchor="middle"
                className="engine-stat-no-data"
              >
                Sem registros
              </text>
            )}
            {geometry.segments.map((segment) =>
              segment.length === 1 ? (
                <circle
                  key={segment[0].index}
                  cx={segment[0].x}
                  cy={segment[0].y}
                  r="1.5"
                  className="engine-stat-point"
                />
              ) : (
                <polyline
                  key={segment[0].index}
                  points={segment.map((point) => `${point.x},${point.y}`).join(' ')}
                  className="engine-stat-line"
                  vectorEffect="non-scaling-stroke"
                />
              ),
            )}
          </svg>
        )}
      </div>
      {indicator && (
        <p className="engine-stat-indicator" data-tone={tone}>
          <span className="engine-stat-indicator-value">
            {indicator.value.trim() ? indicator.value : 'Não informado'}
          </span>{' '}
          <span className="engine-stat-indicator-label">
            {indicator.label.trim() ? indicator.label : 'Base de comparação não informada'}
          </span>
        </p>
      )}
      {detail && <p className="engine-stat-detail">{detail}</p>}
      {trend && <p className="engine-stat-trend">{trend}</p>}
    </div>
  );
}
