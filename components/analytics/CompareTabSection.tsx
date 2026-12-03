"use client";

import { NativeHaptics } from "@/lib/haptics";
import { getCategoryColor } from "@/lib/utils";

type ComparisonRow = {
  category: string;
  costA: number;
  costB: number;
  delta: number;
};

type ComparisonData = {
  labelA: string;
  labelB: string;
  totalA: number;
  totalB: number;
  netDiff: number;
  pctChange: number;
  categoryRows: ComparisonRow[];
};

export default function CompareTabSection({
  comparePreset,
  setComparePreset,
  comparisonData,
  onOpenCompareAModal,
  onOpenCompareBModal,
  formatCurrency,
}: {
  comparePreset: "MONTH" | "QUARTER" | "CUSTOM";
  setComparePreset: (val: "MONTH" | "QUARTER" | "CUSTOM") => void;
  comparisonData: ComparisonData;
  onOpenCompareAModal: () => void;
  onOpenCompareBModal: () => void;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
}) {
  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="bg-card p-4 rounded-3xl border border-border/40 shadow-soft space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-foreground text-sm">Compare Timeframes</h3>
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-500 border border-rose-500/20">
            Variance Analysis
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: "MONTH", label: "Month vs Month" },
              { id: "QUARTER", label: "Quarter vs Quarter" },
              { id: "CUSTOM", label: "Custom Range" },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setComparePreset(preset.id);
                NativeHaptics.lightTick();
              }}
              className={`py-2 px-2 rounded-2xl text-xs font-bold transition-all text-center border active:scale-95 ${
                comparePreset === preset.id
                  ? "bg-rose-500 text-white border-rose-500 shadow-md font-black"
                  : "bg-muted/40 border-border/50 text-muted-foreground hover:text-foreground"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {comparePreset === "CUSTOM" && (
        <div className="bg-card p-4 rounded-3xl border border-border/40 shadow-soft space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onOpenCompareAModal}
              className="p-3.5 rounded-2xl bg-muted/30 border border-border/40 text-left hover:border-primary transition-colors"
            >
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                Period A
              </span>
              <span className="text-xs font-black text-foreground mt-0.5 block">
                {comparisonData.labelA}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenCompareBModal}
              className="p-3.5 rounded-2xl bg-muted/30 border border-border/40 text-left hover:border-primary transition-colors"
            >
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                Period B
              </span>
              <span className="text-xs font-black text-foreground mt-0.5 block">
                {comparisonData.labelB}
              </span>
            </button>
          </div>
        </div>
      )}

      <div className="bg-card p-6 rounded-[2.5rem] border border-border/40 shadow-heavy space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            Spend Comparison
          </span>
          <span
            className={`text-xs font-black px-3 py-1 rounded-full ${
              comparisonData.netDiff > 0
                ? "bg-rose-500/10 text-rose-500 border border-rose-500/20"
                : comparisonData.netDiff < 0
                  ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                  : "bg-muted text-muted-foreground"
            }`}
          >
            {comparisonData.netDiff > 0
              ? `+${formatCurrency(comparisonData.netDiff)} (+${comparisonData.pctChange.toFixed(1)}%) 📈`
              : comparisonData.netDiff < 0
                ? `-${formatCurrency(Math.abs(comparisonData.netDiff))} (${comparisonData.pctChange.toFixed(1)}%) 📉`
                : "0.0%"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl bg-muted/30 border border-border/40">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
              {comparisonData.labelA}
            </span>
            <p className="text-lg font-black text-foreground tabular-nums mt-0.5">
              {formatCurrency(comparisonData.totalA)}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-muted/30 border border-border/40">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
              {comparisonData.labelB}
            </span>
            <p className="text-lg font-black text-foreground tabular-nums mt-0.5">
              {formatCurrency(comparisonData.totalB)}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-card p-6 rounded-[2.5rem] border border-border/40 shadow-soft space-y-4">
        <h3 className="font-black text-foreground text-base">Category Variance</h3>
        <div className="overflow-x-auto rounded-2xl border border-border/40 hide-scrollbar">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 border-b border-border/40">
              <tr>
                <th className="text-left p-3 font-bold text-muted-foreground uppercase tracking-wider">
                  Category
                </th>
                <th className="text-right p-3 font-bold text-muted-foreground uppercase tracking-wider">
                  Period A
                </th>
                <th className="text-right p-3 font-bold text-muted-foreground uppercase tracking-wider">
                  Period B
                </th>
                <th className="text-right p-3 font-bold text-muted-foreground uppercase tracking-wider">
                  Variance
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {comparisonData.categoryRows.map((row) => (
                <tr key={row.category} className="hover:bg-muted/20 transition-colors">
                  <td className="p-3 font-bold text-foreground">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: getCategoryColor(row.category) }}
                      />
                      <span className="truncate max-w-[100px]">{row.category}</span>
                    </div>
                  </td>
                  <td className="p-3 text-right font-medium text-muted-foreground">
                    {formatCurrency(row.costA)}
                  </td>
                  <td className="p-3 text-right font-semibold text-foreground">
                    {formatCurrency(row.costB)}
                  </td>
                  <td className="p-3 text-right font-black">
                    <span
                      className={
                        row.delta > 0
                          ? "text-rose-500"
                          : row.delta < 0
                            ? "text-emerald-500"
                            : "text-muted-foreground"
                      }
                    >
                      {row.delta > 0
                        ? `+${formatCurrency(row.delta)}`
                        : row.delta < 0
                          ? `-${formatCurrency(Math.abs(row.delta))}`
                          : formatCurrency(0)}
                    </span>
                  </td>
                </tr>
              ))}
              {comparisonData.categoryRows.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center p-6 text-muted-foreground font-semibold">
                    No data found for selected periods.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
