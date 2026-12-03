"use client";

import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { Receipt, RotateCcw, ChevronDown, ChevronUp } from "lucide-react";
import { NativeHaptics } from "@/lib/haptics";
import type { Transaction } from "@/lib/types";
import { PieTooltip } from "./AnalyticsTooltips";

export type CategoryBreakdownItem = {
  name: string;
  value: number;
  color: string;
  count: number;
  percentage: number;
  avg: number;
  topTxs: Transaction[];
  currency: string;
};

export default function CategoryDonutChart({
  breakdownType,
  setBreakdownType,
  totalBreakdownAmount,
  breakdownData,
  expandedCategory,
  setExpandedCategory,
  periodOffset,
  timeFilter,
  onJumpToCurrent,
  formatCurrency,
}: {
  breakdownType: "expense" | "income";
  setBreakdownType: (val: "expense" | "income") => void;
  totalBreakdownAmount: number;
  breakdownData: CategoryBreakdownItem[];
  expandedCategory: string | null;
  setExpandedCategory: (val: string | null) => void;
  periodOffset: number;
  timeFilter: "WEEK" | "MONTH" | "YEAR" | "CUSTOM";
  onJumpToCurrent: () => void;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
}) {
  return (
    <div className="bg-card p-3.5 sm:p-6 rounded-2xl sm:rounded-[2.5rem] shadow-heavy border border-border/40 space-y-3.5 sm:space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-black text-foreground text-base sm:text-lg">Category Breakdown</h3>
          <p className="text-[11px] sm:text-xs font-semibold text-muted-foreground">Distribution &amp; shares</p>
        </div>

        <div className="bg-muted p-1 rounded-xl flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setBreakdownType("expense");
              NativeHaptics.lightTick();
            }}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              breakdownType === "expense"
                ? "bg-rose-500 text-white shadow-sm font-black"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Expense
          </button>
          <button
            type="button"
            onClick={() => {
              setBreakdownType("income");
              NativeHaptics.lightTick();
            }}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              breakdownType === "income"
                ? "bg-emerald-500 text-white shadow-sm font-black"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Income
          </button>
        </div>
      </div>

      <div className="relative h-[280px] w-full flex items-center justify-center">
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
            Total {breakdownType === "expense" ? "Spent" : "Earned"}
          </span>
          <span className="font-black text-2xl text-foreground tabular-nums mt-0.5">
            {formatCurrency(totalBreakdownAmount)}
          </span>
        </div>

        <ResponsiveContainer width="100%" height="100%">
          <PieChart margin={{ top: 10, right: 10, bottom: 10, left: 10 }}>
            <Pie
              data={breakdownData}
              innerRadius={78}
              outerRadius={108}
              paddingAngle={3}
              dataKey="value"
              stroke="none"
            >
              {breakdownData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip content={<PieTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>

      <div className="space-y-2.5 pt-2 border-t border-border/40">
        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-muted-foreground px-1">
          <span>Category</span>
          <span>Share &amp; Total</span>
        </div>

        {breakdownData.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 px-4 text-center rounded-2xl bg-muted/20 border border-dashed border-border/60">
            <div className="w-10 h-10 rounded-2xl bg-muted/60 flex items-center justify-center text-muted-foreground/60 mb-2.5">
              <Receipt className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-foreground mb-1">
              No {breakdownType} records in this period
            </p>
            <p className="text-[11px] text-muted-foreground max-w-xs mb-3">
              {periodOffset !== 0 || timeFilter === "CUSTOM"
                ? "You are viewing a past or custom time range with no transactions."
                : `Log your first ${breakdownType} to see category distributions here.`}
            </p>
            {(periodOffset !== 0 || timeFilter === "CUSTOM") && (
              <button
                type="button"
                onClick={onJumpToCurrent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Jump to Current Period
              </button>
            )}
          </div>
        ) : (
          breakdownData.map((cat) => {
            const isExpanded = expandedCategory === cat.name;
            return (
              <div
                key={cat.name}
                className="rounded-2xl bg-muted/30 border border-border/30 overflow-hidden transition-all"
              >
                <button
                  type="button"
                  onClick={() => {
                    setExpandedCategory(isExpanded ? null : cat.name);
                    NativeHaptics.lightTick();
                  }}
                  className="w-full p-3.5 text-left space-y-2 hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-3.5 h-3.5 rounded-full shrink-0 shadow-sm"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="text-xs font-bold text-foreground truncate">
                        {cat.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-semibold">
                        ({cat.count} tx)
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right tabular-nums">
                        <span className="text-xs font-black text-foreground">
                          {formatCurrency(cat.value)}
                        </span>
                        <span className="text-[11px] font-bold text-muted-foreground ml-1.5">
                          ({cat.percentage.toFixed(1)}%)
                        </span>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                      )}
                    </div>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-muted/60 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${cat.percentage}%`,
                        backgroundColor: cat.color,
                      }}
                    />
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-3.5 pb-3.5 pt-1 space-y-2 border-t border-border/20 bg-muted/20 text-xs animate-in fade-in duration-150">
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground font-bold">
                      <span>Average: {formatCurrency(cat.avg)}</span>
                      <span>Top Transactions:</span>
                    </div>

                    <div className="space-y-1.5">
                      {cat.topTxs.map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between bg-card p-2 rounded-xl border border-border/30"
                        >
                          <div className="min-w-0 pr-2">
                            <p className="font-bold text-foreground text-xs truncate">
                              {tx.note || tx.category}
                            </p>
                            <p className="text-[9px] text-muted-foreground">
                              {new Date(tx.date).toLocaleDateString()} • {tx.account}
                            </p>
                          </div>
                          <span className="font-black text-foreground shrink-0 text-xs">
                            {formatCurrency(Number(tx.amount))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
