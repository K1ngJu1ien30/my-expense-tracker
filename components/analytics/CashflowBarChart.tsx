"use client";

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { BarTooltip } from "./AnalyticsTooltips";

export default function CashflowBarChart({
  data,
  categories,
  colors,
}: {
  data: Array<Record<string, string | number>>;
  categories: string[];
  colors: string[];
}) {
  if (data.length === 0) return null;

  return (
    <div className="bg-card p-6 rounded-[2.5rem] shadow-soft border border-border/40 space-y-4">
      <div>
        <h3 className="font-black text-foreground text-base">Cash Flow Trends</h3>
        <p className="text-[11px] font-semibold text-muted-foreground">Expenses over time</p>
      </div>

      <div className="w-full overflow-x-auto pb-2 hide-scrollbar">
        <div
          className="h-[240px]"
          style={{ minWidth: `${Math.max(100, data.length * 50)}px` }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              margin={{ top: 10, right: 10, left: -20, bottom: 20 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border)"
                opacity={0.4}
              />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)", fontWeight: 600 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)", fontWeight: 600 }}
              />
              <Tooltip
                content={<BarTooltip />}
                cursor={{ fill: "var(--muted)", opacity: 0.2 }}
              />
              {categories.map((cat, i) => (
                <Bar
                  key={cat}
                  dataKey={cat}
                  stackId="a"
                  fill={colors[i % colors.length]}
                  radius={
                    i === categories.length - 1
                      ? [4, 4, 0, 0]
                      : [0, 0, 0, 0]
                  }
                  maxBarSize={22}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
