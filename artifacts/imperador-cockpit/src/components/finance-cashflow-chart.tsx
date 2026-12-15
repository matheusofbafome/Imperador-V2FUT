import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@workspace/imperador-design-system/components/ui/chart";
import { CardContent } from "@workspace/imperador-design-system/components/ui/card";

const cashflowChartConfig = {
  realizedIn: {
    label: "Entradas",
    color: "hsl(var(--chart-2))",
  },
  realizedOut: {
    label: "Saídas",
    color: "hsl(var(--chart-3))",
  },
} satisfies ChartConfig;

function wrapAccountName(name: string, maxCharacters: number) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    let remaining = word;

    while (remaining.length > maxCharacters) {
      if (line) {
        lines.push(line);
        line = "";
      }
      lines.push(remaining.slice(0, maxCharacters));
      remaining = remaining.slice(maxCharacters);
    }

    if (!remaining) continue;
    if (line && `${line} ${remaining}`.length > maxCharacters) {
      lines.push(line);
      line = remaining;
    } else {
      line = line ? `${line} ${remaining}` : remaining;
    }
  }

  if (line) lines.push(line);
  return lines.length ? lines : [name];
}

function WrappedAccountTick({
  x = 0,
  y = 0,
  payload,
  maxCharacters,
}: {
  x?: number;
  y?: number;
  payload?: { value?: unknown };
  maxCharacters: number;
}) {
  const name = String(payload?.value ?? "");
  const lines = wrapAccountName(name, maxCharacters);

  return (
    <g transform={`translate(${x},${y})`}>
      <text
        className="fill-muted-foreground text-[10px]"
        textAnchor="middle"
        dy={10}
      >
        <title>{name}</title>
        {lines.map((line, index) => (
          <tspan key={`${line}-${index}`} x={0} dy={index === 0 ? 0 : 12}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

export default function FinanceCashflowChart({
  data,
}: {
  data: { name: string; realizedIn: number; realizedOut: number }[];
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(0);

  useEffect(() => {
    const container = chartRef.current;
    if (!container) return;

    const observer = new ResizeObserver(([entry]) => {
      setChartWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const compact = chartWidth > 0 && chartWidth < 560;
  const maxCharacters = Math.max(
    5,
    Math.floor((chartWidth - 84) / Math.max(data.length, 1) / 6),
  );
  const tickLineCount = compact
    ? Math.max(
        1,
        ...data.map((item) => wrapAccountName(item.name, maxCharacters).length),
      )
    : 1;

  return (
    <CardContent className="p-4 pt-0">
      <div ref={chartRef} className="w-full">
        <ChartContainer
          config={cashflowChartConfig}
          className="h-[210px] w-full"
        >
          <BarChart
            data={data}
            accessibilityLayer
            title="Entradas e saídas realizadas por conta"
            desc="Use as setas esquerda e direita para percorrer as contas. As entradas e saídas realizadas de cada conta são anunciadas no tooltip."
            margin={{ top: 8, right: 12, left: 0, bottom: compact ? 4 : 0 }}
          >
            <CartesianGrid
              vertical={false}
              strokeDasharray="3 3"
              className="stroke-border/60"
            />
            <XAxis
              dataKey="name"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              interval={compact ? 0 : undefined}
              minTickGap={compact ? 8 : undefined}
              height={
                compact ? Math.max(30, tickLineCount * 12 + 8) : undefined
              }
              tick={
                compact ? (
                  <WrappedAccountTick maxCharacters={maxCharacters} />
                ) : undefined
              }
              className="text-xs"
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={64}
              className="font-mono text-[11px]"
            />
            <ChartTooltip
              accessibilityLayer
              content={<ChartTooltipContent />}
            />
            <Bar
              dataKey="realizedIn"
              fill="var(--color-realizedIn)"
              radius={[4, 4, 0, 0]}
              maxBarSize={36}
            />
            <Bar
              dataKey="realizedOut"
              fill="var(--color-realizedOut)"
              radius={[4, 4, 0, 0]}
              maxBarSize={36}
            />
        </BarChart>
        </ChartContainer>
      </div>
    </CardContent>
  );
}
