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
  return (
    <ChartContainer config={focusChartConfig} className="h-[140px] w-full">
      <BarChart data={data} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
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
          className="font-mono text-[10px]"
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
          className="font-mono text-[10px]"
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar
          dataKey="minutes"
          fill="var(--color-minutes)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ChartContainer>
  );
}
