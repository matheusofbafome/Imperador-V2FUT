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

export default function FinanceCashflowChart({
  data,
}: {
  data: { name: string; realizedIn: number; realizedOut: number }[];
}) {
  return (
    <CardContent className="p-4 pt-0">
      <ChartContainer config={cashflowChartConfig} className="h-[210px] w-full">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
            className="text-xs"
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={64}
            className="font-mono text-[11px]"
          />
          <ChartTooltip content={<ChartTooltipContent />} />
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
    </CardContent>
  );
}
