"use client";

import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { velocityFilterExplainer } from "@/lib/velocity";
import { VelocityTooltip } from "./AnalyticsTooltips";

export default function VelocityLineChart({
  currency,
  accentColor,
  dailyAvg,
  projectedTotal,
  data,
  formatCurrency,
}: {
  currency: string;
  accentColor: string;
  dailyAvg: number;
  projectedTotal: number;
  data: Array<{ day: number; actual?: number; projected?: number; currency: string }>;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
}) {
  return (
    <div className="bg-card p-6 rounded-[2.5rem] shadow-soft border border-border/40 space-y-4">
      <div>
        <h3 className="font-bold text-foreground">Spending Velocity</h3>
        <p className="text-xs text-muted-foreground font-medium mt-1">
          At your current pace of{" "}
          <span className="font-bold" style={{ color: accentColor }}>
            {currency} {dailyAvg.toFixed(2)}/day
          </span>
          , you are projected to spend:
        </p>
        <p className="text-2xl font-black mt-2" style={{ color: accentColor }}>
          {formatCurrency(projectedTotal)}
        </p>
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mt-0.5">
          end-of-month projection
        </p>
        <p className="text-[10px] font-medium text-muted-foreground/80 mt-2 leading-snug">
          {velocityFilterExplainer()}
        </p>
      </div>

      <div className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 5, right: 10, left: -20, bottom: 0 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="var(--border)"
              opacity={0.4}
            />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: "var(--muted-foreground)", fontWeight: 600 }}
              interval={4}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: "var(--muted-foreground)", fontWeight: 600 }}
            />
            <Tooltip content={<VelocityTooltip />} />
            <Line
              type="monotone"
              dataKey="actual"
              stroke={accentColor}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5, fill: accentColor }}
            />
            <Line
              type="monotone"
              dataKey="projected"
              stroke={accentColor}
              strokeWidth={2}
              strokeDasharray="6 4"
              strokeOpacity={0.4}
              dot={false}
              activeDot={{ r: 4, fill: accentColor, strokeOpacity: 0.4 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="flex items-center gap-4 pt-1">
        <div className="flex items-center gap-2">
          <div className="w-6 h-0.5 rounded-full" style={{ backgroundColor: accentColor }} />
          <span className="text-[10px] font-bold text-muted-foreground">Actual</span>
        </div>
        <div className="flex items-center gap-2">
          <div
            className="w-6 h-0.5 rounded-full opacity-40"
            style={{ backgroundColor: accentColor, borderTop: "2px dashed" }}
          />
          <span className="text-[10px] font-bold text-muted-foreground">Projected</span>
        </div>
      </div>
    </div>
  );
}
