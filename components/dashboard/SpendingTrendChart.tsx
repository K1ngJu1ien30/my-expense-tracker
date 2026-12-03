"use client";

import { LineChart, Line, ResponsiveContainer, Tooltip } from "recharts";

export type TrendDataPoint = {
  name: string;
  dateKey: string;
  income: number;
  value: number;
  transactions: number;
  currency: string;
};

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: TrendDataPoint }>;
  label?: string;
}) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-card shadow-xl rounded-xl p-3 border border-gray-100 dark:border-white/10 outline-none min-w-[120px]">
        <p className="text-xs font-bold text-muted-foreground mb-2 pb-2 border-b border-border/50">
          {label} Summary
        </p>
        <div className="space-y-1 text-sm font-semibold">
          <p className="text-rose-500">
            Expenses: {data.currency} {Number(data.value).toFixed(2)}
          </p>
          {data.income > 0 && (
            <p className="text-emerald-500">
              Income: {data.currency} {Number(data.income).toFixed(2)}
            </p>
          )}
        </div>
      </div>
    );
  }
  return null;
};

export default function SpendingTrendChart({
  data,
}: {
  data: TrendDataPoint[];
}) {
  return (
    <div className="bg-card p-4 sm:p-5.5 rounded-2xl sm:rounded-3xl shadow-soft border border-border/40">
      <div className="flex items-center justify-between mb-3 sm:mb-4">
        <h3 className="font-bold text-foreground text-sm sm:text-base">Spending Trend</h3>
        <span className="text-[11px] sm:text-xs font-semibold text-muted-foreground">
          Past 7 Days
        </span>
      </div>
      <div className="h-[155px] sm:h-[175px] lg:h-[210px] w-full" style={{ minWidth: 0 }}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <LineChart data={data}>
            <Line
              type="monotone"
              dataKey="value"
              stroke="var(--foreground)"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5, fill: "var(--foreground)" }}
            />
            <Tooltip
              content={<CustomTooltip />}
              cursor={{
                stroke: "var(--border)",
                strokeWidth: 1.5,
                strokeDasharray: "4 4",
                fill: "transparent",
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex justify-between text-[10px] sm:text-xs text-muted-foreground font-medium px-1 mt-2.5 sm:mt-3 pt-2 sm:pt-2.5 border-t border-border/30">
        {data.map((d, i) => (
          <span key={i}>{d.name}</span>
        ))}
      </div>
    </div>
  );
}
