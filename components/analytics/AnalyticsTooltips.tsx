"use client";

type ChartPayload = {
  name?: string | number;
  value?: number | string;
  dataKey?: string | number;
  fill?: string;
  stroke?: string;
  color?: string;
  payload?: { fill?: string; color?: string; currency?: string; percentage?: number };
};

type TooltipProps = {
  active?: boolean;
  payload?: ChartPayload[];
  label?: string | number;
};

export const PieTooltip = ({ active, payload }: TooltipProps) => {
  if (active && payload && payload.length) {
    const first = payload[0];
    const { name, value } = first;
    const color = first.payload?.fill || first.payload?.color || "#ef4444";
    const pct =
      first.payload?.percentage !== undefined
        ? Number(first.payload.percentage).toFixed(1)
        : "0";
    return (
      <div className="bg-card/95 backdrop-blur-2xl border border-border/60 rounded-2xl shadow-heavy p-3 min-w-[160px]">
        <p className="text-xs font-bold text-muted-foreground mb-1.5 pb-1 border-b border-border/40">
          {name}
        </p>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: color }} />
            <span className="text-xs font-black text-foreground">{pct}%</span>
          </div>
          <span className="text-xs font-black text-foreground">
            {first.payload?.currency || "RM"}{" "}
            {Number(value).toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </span>
        </div>
      </div>
    );
  }
  return null;
};

export const BarTooltip = ({ active, payload, label }: TooltipProps) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-card/95 backdrop-blur-2xl border border-border/60 rounded-2xl shadow-heavy p-3 min-w-[150px]">
        <p className="text-xs font-bold text-muted-foreground mb-2 pb-1.5 border-b border-border/40">
          {label}
        </p>
        <div className="space-y-1.5">
          {payload.map((entry, i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: entry.fill || entry.color }}
                />
                <span className="text-xs font-semibold text-muted-foreground truncate">
                  {entry.dataKey}
                </span>
              </div>
              <span className="text-xs font-black text-foreground shrink-0">
                {entry.payload?.currency || ""} {Number(entry.value).toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
};

export const VelocityTooltip = ({ active, payload, label }: TooltipProps) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-card/95 backdrop-blur-2xl border border-border/60 rounded-2xl shadow-heavy p-3 min-w-[130px]">
        <p className="text-xs font-bold text-muted-foreground mb-2 pb-2 border-b border-border/40">
          Day {label}
        </p>
        {payload.map((entry, i) => (
          <div key={i} className="flex items-center gap-2">
            <div
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: entry.stroke || entry.color }}
            />
            <span className="text-xs font-black text-foreground">
              {entry.payload?.currency || ""} {Number(entry.value).toFixed(2)}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};
