import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@workspace/imperador-design-system/components/ui/chart";

const focusChartConfig = {
  minutes: {
    label: "Foco (min)",
    color: "hsl(var(--chart-2))",
  },
} satisfies ChartConfig;

export default function FocusDailyChart({
  data,
}: {
  data: { day: string; date: string; minutes: number }[];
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

  return (
    <div ref={chartRef} className="w-full">
      <ChartContainer config={focusChartConfig} className="h-[140px] w-full">
        <BarChart
          data={data}
          accessibilityLayer
          title="Minutos de foco por dia"
          desc="Use as setas esquerda e direita para percorrer os dias. O valor de foco de cada dia é anunciado no tooltip."
          margin={{ top: 8, right: 4, left: compact ? 0 : -24, bottom: 0 }}
        >
          <CartesianGrid
            vertical={false}
            strokeDasharray="3 3"
            className="stroke-border/60"
          />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            tickMargin={6}
            interval={compact ? 0 : undefined}
            minTickGap={compact ? 4 : undefined}
            className="font-mono text-[10px]"
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            width={compact ? 30 : undefined}
            className="font-mono text-[10px]"
          />
          <ChartTooltip
            accessibilityLayer
            content={<ChartTooltipContent />}
          />
          <Bar
            dataKey="minutes"
            fill="var(--color-minutes)"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
        </BarChart>
      </ChartContainer>
    </div>
  );
}
