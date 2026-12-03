"use client";

import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { TrendingUp, Wallet, Target, Receipt, CreditCard } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Goal } from "@/lib/types";

type ClaimsSummary = {
  total: number;
  count: number;
  distinctPayees: number;
};

type CreditCardSummary = {
  cardCount: number;
  totalDebt: number;
  totalLimit: number;
  utilization: number;
};

export default function DashboardSidebarWidgets({
  todayCount,
  todayTotal,
  weeklyTotal,
  showRecapPrompt,
  onOpenReceipt,
  onDismissRecap,
  claimsSummary,
  creditCardSummary,
  pinnedGoals,
  currency,
  formatCurrency,
}: {
  todayCount: number;
  todayTotal: number;
  weeklyTotal: number;
  showRecapPrompt: boolean;
  onOpenReceipt: () => void;
  onDismissRecap: () => void;
  claimsSummary: ClaimsSummary | null;
  creditCardSummary: CreditCardSummary | null;
  pinnedGoals: Goal[];
  currency: string;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
}) {
  return (
    <div className="lg:col-span-5 xl:col-span-4 space-y-5 sm:space-y-6">
      {/* Insights Row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Link
          href="/history"
          className="bg-card w-full text-left p-3.5 sm:p-4.5 rounded-2xl sm:rounded-3xl shadow-soft border border-border/40 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer flex flex-col justify-between min-h-[100px] sm:min-h-[115px] group"
        >
          <div className="bg-primary/5 w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center mb-2 group-hover:bg-primary/10 transition-colors">
            <Wallet className="w-4 h-4 text-primary" aria-hidden="true" />
          </div>
          <div>
            <p className="text-muted-foreground text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-0.5">
              Today
            </p>
            {todayCount === 0 ? (
              <p className="text-xs font-semibold text-muted-foreground/80">No transactions</p>
            ) : (
              <p className="text-base sm:text-xl font-black text-foreground tabular-nums">
                {formatCurrency(todayTotal)}
              </p>
            )}
          </div>
        </Link>
        <Link
          href="/history"
          className="bg-card w-full text-left p-3.5 sm:p-4.5 rounded-2xl sm:rounded-3xl shadow-soft border border-border/40 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer flex flex-col justify-between min-h-[100px] sm:min-h-[115px] group"
        >
          <div className="bg-rose-500/10 w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center mb-2 group-hover:bg-rose-500/20 transition-colors">
            <TrendingUp className="w-4 h-4 text-rose-500" aria-hidden="true" />
          </div>
          <div>
            <p className="text-muted-foreground text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-0.5">
              Weekly
            </p>
            <p className="text-base sm:text-xl font-black text-foreground tabular-nums">
              {formatCurrency(weeklyTotal)}
            </p>
          </div>
        </Link>
      </div>

      {/* Monthly-Recap Auto-Prompt */}
      <AnimatePresence>
        {showRecapPrompt && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ type: "spring", damping: 26, stiffness: 300 }}
            className="relative rounded-2xl sm:rounded-3xl border border-amber-400/40 p-3.5 sm:p-4 flex items-center gap-3 overflow-hidden shadow-soft"
            style={{
              background:
                "linear-gradient(135deg, rgba(253, 248, 235, 0.95) 0%, rgba(248, 241, 222, 0.95) 100%)",
              color: "#3a3a37",
            }}
          >
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-amber-500/20 flex items-center justify-center shrink-0">
              <Receipt className="w-4 h-4 sm:w-5 sm:h-5 text-amber-700" aria-hidden="true" />
            </div>
            <button
              type="button"
              onClick={onOpenReceipt}
              className="flex-1 text-left active:scale-[0.99] transition-transform cursor-pointer"
              aria-label="Open last month's receipt"
            >
              <p className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-amber-700">
                Your monthly receipt is ready
              </p>
              <p className="text-xs sm:text-sm font-bold mt-0.5">Tap to view &amp; share →</p>
            </button>
            <button
              type="button"
              aria-label="Dismiss recap prompt"
              onClick={onDismissRecap}
              className="p-1 text-stone-500 hover:text-stone-800 transition-colors shrink-0 text-base leading-none font-bold cursor-pointer"
            >
              <span aria-hidden="true">×</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Split-Bill Widget */}
      {claimsSummary && (
        <Link
          href="/hub/claims"
          className="bg-card p-3.5 sm:p-4.5 rounded-2xl sm:rounded-3xl shadow-soft border border-amber-500/30 flex items-center gap-3.5 hover:border-amber-500/60 active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="bg-amber-500/10 w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center shrink-0">
            <Receipt className="w-4 h-4 sm:w-5 sm:h-5 text-amber-500" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-amber-500">
              Unclaimed
            </p>
            <p className="text-sm sm:text-base font-black text-foreground leading-tight tabular-nums">
              {formatCurrency(claimsSummary.total)}
            </p>
            <p className="text-[10px] sm:text-[11px] text-muted-foreground font-medium mt-0.5 truncate">
              {claimsSummary.count} expense{claimsSummary.count !== 1 ? "s" : ""}
              {claimsSummary.distinctPayees > 0 &&
                ` · ${claimsSummary.distinctPayees} payee${claimsSummary.distinctPayees !== 1 ? "s" : ""}`}
            </p>
          </div>
          <span className="text-[10px] font-bold text-amber-500/80 uppercase tracking-wider shrink-0">
            Review →
          </span>
        </Link>
      )}

      {/* Credit Card Overview Widget */}
      {creditCardSummary && (
        <Link
          href="/hub/credit-cards"
          className="bg-card p-3.5 sm:p-4.5 rounded-2xl sm:rounded-3xl shadow-soft border border-rose-500/20 hover:border-rose-500/50 flex flex-col gap-2.5 sm:gap-3 transition-all cursor-pointer block"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="bg-rose-500/10 w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 text-rose-500">
                <CreditCard className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-rose-500 block">
                  Credit Cards ({creditCardSummary.cardCount})
                </span>
                <span className="text-xs sm:text-sm font-black text-foreground font-mono tabular-nums">
                  {formatCurrency(creditCardSummary.totalDebt)} Outstanding
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold text-rose-500 hover:underline">
              Dashboard →
            </span>
          </div>

          {creditCardSummary.totalLimit > 0 && (
            <div className="space-y-1.5 bg-muted/20 p-2.5 sm:p-3 rounded-xl border border-border/40">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground font-medium">Utilization:</span>
                <span className="font-mono font-bold text-foreground">
                  {creditCardSummary.utilization.toFixed(1)}% of{" "}
                  {formatCurrency(creditCardSummary.totalLimit)}
                </span>
              </div>
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    creditCardSummary.utilization > 70
                      ? "bg-rose-500"
                      : creditCardSummary.utilization > 30
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                  )}
                  style={{
                    width: `${Math.min(100, Math.max(2, creditCardSummary.utilization))}%`,
                  }}
                />
              </div>
            </div>
          )}
        </Link>
      )}

      {/* Savings Goals Section */}
      <div className="space-y-2.5 sm:space-y-3.5">
        <div className="flex justify-between items-center px-1">
          <h3 className="font-bold text-foreground text-sm sm:text-base">Savings Goals</h3>
          <Link
            href="/goals"
            className="text-[11px] sm:text-xs font-bold text-primary uppercase hover:underline transition-all"
          >
            View All
          </Link>
        </div>
        <div className="space-y-2.5 sm:space-y-3">
          {pinnedGoals.length === 0 && (
            <div className="bg-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-soft border border-border/40 text-center">
              <p className="text-muted-foreground text-xs font-medium">
                No pinned goals yet. Pin them in Goals!
              </p>
            </div>
          )}
          {pinnedGoals.map((g) => (
            <div
              key={`${g.id}-${g.current}`}
              className="bg-card p-3.5 sm:p-4 rounded-2xl shadow-soft border border-border/40 relative space-y-2 sm:space-y-2.5"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`${g.bg} p-2 sm:p-2.5 rounded-xl shrink-0`}>
                    <Target className={`w-4 h-4 ${g.color.replace("bg-", "text-")}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                      {g.title}
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-muted-foreground font-medium truncate">
                      {g.subtitle}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs sm:text-sm font-bold text-primary font-mono">
                    {currency} {g.current.toLocaleString()}{" "}
                    <span className="text-muted-foreground font-medium text-[10px]">
                      / {g.target >= 1000 ? `${g.target / 1000}k` : g.target}
                    </span>
                  </p>
                </div>
              </div>
              <div className="h-2 sm:h-2.5 bg-muted rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{
                    width: `${g.target > 0 ? Math.min(Math.max((g.current / g.target) * 100, 0), 100) : 0}%`,
                  }}
                  transition={{ duration: 1, ease: "easeOut", delay: 0.1 }}
                  className={`h-full ${g.color} rounded-full`}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
