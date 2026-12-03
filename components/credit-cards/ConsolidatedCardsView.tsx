"use client";

import { CreditCard, Clock, Bell, AlertTriangle, ShieldCheck, Gift } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Account } from "@/lib/types";
import type { CreditCardReminder } from "@/lib/creditCardReminders";

function formatCompactMoney(amount: number): string {
  return amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function ConsolidatedCardsView({
  allReminders,
  creditCards,
  balancesByName,
  consolidated,
  consolidatedCashback,
  currency,
  accentColor,
  onSelectCard,
  onPayCard,
}: {
  allReminders: CreditCardReminder[];
  creditCards: Account[];
  balancesByName: Record<string, number>;
  consolidated: {
    totalDebt: number;
    totalAvailable: number;
    totalLimit: number;
    overallUtilization: number;
    hasLimit: boolean;
  };
  consolidatedCashback: {
    totalEstimated: number;
    ytdConfirmed: number;
    thisMonthConfirmed: number;
  };
  currency: string;
  accentColor: string;
  onSelectCard: (idOrName: string) => void;
  onPayCard: (idOrName: string) => void;
}) {
  return (
    <div className="space-y-4">
      {allReminders.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-rose-500 animate-pulse" />
              <h2 className="text-sm font-bold text-foreground">Payment Reminders</h2>
            </div>
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-500">
              {allReminders.length} Due
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {allReminders.map((rem) => (
              <div
                key={rem.id}
                className={cn(
                  "p-3.5 rounded-2xl border shadow-soft flex items-center justify-between gap-3 transition-all",
                  rem.urgency === "overdue"
                    ? "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                    : rem.urgency === "due_today"
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400"
                      : "bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={cn(
                      "w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white",
                      rem.urgency === "overdue"
                        ? "bg-rose-500"
                        : rem.urgency === "due_today"
                          ? "bg-amber-500"
                          : "bg-blue-500"
                    )}
                  >
                    {rem.urgency === "overdue" ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold truncate block text-foreground">
                      {rem.cardName}
                      {rem.cardLastFour ? ` ••${rem.cardLastFour}` : ""}
                    </span>
                    <p className="text-[11px] font-semibold text-foreground">
                      {currency} {rem.remainingBalance.toFixed(2)} ·{" "}
                      {rem.urgency === "overdue"
                        ? `Overdue ${Math.abs(rem.daysRemaining)}d`
                        : rem.urgency === "due_today"
                          ? "Due Today"
                          : `Due in ${rem.daysRemaining}d`}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onPayCard(rem.cardId)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold text-white shadow-soft transition-all cursor-pointer shrink-0",
                    rem.urgency === "overdue"
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "bg-primary hover:opacity-90"
                  )}
                >
                  Pay
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="p-5 sm:p-6 rounded-[1.75rem] sm:rounded-[2.25rem] bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-950 text-white shadow-heavy border border-white/10 space-y-4 relative overflow-hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
              All Cards Overview
            </span>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/10 text-gray-200">
            {creditCards.length} Active
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          <div className="bg-black/30 px-2.5 py-2.5 sm:p-3 rounded-xl sm:rounded-2xl min-w-0">
            <span className="text-gray-400 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider block">
              Outstanding
            </span>
            <span className="inline-flex items-baseline gap-0.5 text-[13px] sm:text-lg font-black text-rose-400 font-mono whitespace-nowrap tabular-nums mt-0.5">
              <span className="text-[9px] sm:text-xs font-bold opacity-75">{currency}</span>
              <span>{formatCompactMoney(consolidated.totalDebt)}</span>
            </span>
          </div>
          <div className="bg-black/30 px-2.5 py-2.5 sm:p-3 rounded-xl sm:rounded-2xl min-w-0">
            <span className="text-gray-400 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider block">
              Available
            </span>
            <span className="inline-flex items-baseline gap-0.5 text-[13px] sm:text-lg font-black text-emerald-400 font-mono whitespace-nowrap tabular-nums mt-0.5">
              <span className="text-[9px] sm:text-xs font-bold opacity-75">{currency}</span>
              <span>{formatCompactMoney(consolidated.totalAvailable)}</span>
            </span>
          </div>
          <div className="bg-black/30 px-2.5 py-2.5 sm:p-3 rounded-xl sm:rounded-2xl min-w-0">
            <span className="text-gray-400 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider block">
              Limit
            </span>
            <span className="inline-flex items-baseline gap-0.5 text-[13px] sm:text-lg font-black text-gray-100 font-mono whitespace-nowrap tabular-nums mt-0.5">
              <span className="text-[9px] sm:text-xs font-bold opacity-75">{currency}</span>
              <span>{formatCompactMoney(consolidated.totalLimit)}</span>
            </span>
          </div>
        </div>

        {consolidated.hasLimit && (
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-white/70 font-semibold">Overall Utilization</span>
              <span
                className={cn(
                  "font-mono font-bold",
                  consolidated.overallUtilization > 70
                    ? "text-rose-400"
                    : consolidated.overallUtilization > 30
                      ? "text-amber-400"
                      : "text-emerald-400"
                )}
              >
                {consolidated.overallUtilization.toFixed(1)}% used
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-500",
                  consolidated.overallUtilization > 70
                    ? "bg-rose-500"
                    : consolidated.overallUtilization > 30
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                )}
                style={{
                  width: `${Math.min(100, Math.max(consolidated.overallUtilization > 0 ? 2 : 0, consolidated.overallUtilization))}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-3 rounded-2xl bg-card border border-border/60 shadow-soft flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-500 flex items-center justify-center shrink-0">
            <Gift className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-bold text-foreground block">Total Cashback</span>
            <span className="text-[11px] text-muted-foreground font-mono block truncate">
              Pending {currency} {consolidatedCashback.totalEstimated.toFixed(2)} · YTD +{currency} {consolidatedCashback.ytdConfirmed.toFixed(2)}
            </span>
          </div>
        </div>
        <span className="text-[11px] font-mono font-bold text-emerald-500 whitespace-nowrap">
          +{currency} {consolidatedCashback.thisMonthConfirmed.toFixed(2)} mo
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {creditCards.map((card) => {
          const bal = balancesByName[card.name] ?? (Number(card.openingBalance) || 0);
          const cardDebt = bal < 0 ? Math.abs(bal) : 0;
          const limit = Number(card.creditLimit || 0);
          const avail = limit > 0 ? Math.max(0, limit - cardDebt) : 0;
          const util = limit > 0 ? Math.round((cardDebt / limit) * 100) : 0;
          const cCur = (card.currencyCode || currency).trim().toUpperCase();

          return (
            <div
              key={card.id || card.name}
              onClick={() => onSelectCard(card.id || card.name)}
              className="p-4 rounded-2xl bg-card border border-border/60 hover:border-border transition-all shadow-soft cursor-pointer space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0"
                    style={{
                      backgroundColor: card.cardDetails?.cardColor || accentColor || "#3b82f6",
                    }}
                  >
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-foreground truncate">{card.name}</h3>
                    <p className="text-[10px] text-muted-foreground font-mono">
                      ••{card.cardDetails?.cardLastFour || "0000"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPayCard(card.id || card.name);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary hover:text-white text-xs font-bold transition-all shrink-0"
                >
                  Pay
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground text-[10px] block">Outstanding</span>
                  <span className="font-black font-mono tabular-nums text-rose-500 whitespace-nowrap">
                    {cCur} {formatCompactMoney(cardDebt)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground text-[10px] block">Available</span>
                  <span className="font-black font-mono tabular-nums text-emerald-500 whitespace-nowrap">
                    {cCur} {formatCompactMoney(avail)}
                  </span>
                </div>
              </div>

              {limit > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>Utilization</span>
                    <span className="font-mono font-bold">{util}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        util > 70 ? "bg-rose-500" : util > 30 ? "bg-amber-500" : "bg-emerald-500"
                      )}
                      style={{ width: `${Math.min(100, util)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
