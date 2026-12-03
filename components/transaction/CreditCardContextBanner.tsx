"use client";

import { ArrowRight, CreditCard } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CreditCardTxType } from "@/lib/types";
import type { TxType } from "./SegmentedControl";

export function CreditCardContextBanner({
  txType,
  isCreditCardSource,
  isCreditCardDest,
  account,
  toAccount,
  creditCardTxType,
  setCreditCardTxType,
  isPoolLocked,
  onOpenDetailedPayment,
}: {
  txType: TxType;
  isCreditCardSource: boolean;
  isCreditCardDest: boolean;
  account: string;
  toAccount: string;
  creditCardTxType: CreditCardTxType;
  setCreditCardTxType: (t: CreditCardTxType) => void;
  isPoolLocked: boolean;
  onOpenDetailedPayment: () => void;
}) {
  if (txType === "Expense" && isCreditCardSource) {
    return (
      <div className="p-3.5 bg-purple-500/10 border border-purple-500/20 rounded-2xl flex flex-col gap-2 animate-in fade-in slide-in-from-top-1 duration-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-300">
            <CreditCard className="w-4 h-4 shrink-0 text-purple-500" aria-hidden="true" />
            <span>Credit Card Expense</span>
          </div>
          <span className="text-[10px] font-bold text-rose-500 bg-rose-500/15 px-2 py-0.5 rounded-full">
            Increases Debt
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          Card swipe increases liability. <strong>Does not deduct liquid cash</strong> until you settle the bill.
        </p>
        <div className="flex items-center gap-1.5 pt-0.5">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mr-1">
            Type:
          </span>
          {(["purchase", "fee", "interest"] as const).map((t) => (
            <button
              key={t}
              type="button"
              disabled={isPoolLocked}
              onClick={() => !isPoolLocked && setCreditCardTxType(t)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[10px] font-bold capitalize transition-all",
                creditCardTxType === t
                  ? "bg-purple-600 text-white shadow-xs font-black"
                  : "bg-card text-muted-foreground hover:bg-muted border border-border/60",
                isPoolLocked && "opacity-60 cursor-not-allowed"
              )}
            >
              {t === "purchase" ? "🛒 Purchase" : t === "fee" ? "🏦 Fee" : "📈 Interest"}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (txType === "Transfer" && isCreditCardDest) {
    return (
      <div className="p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex flex-col gap-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700 dark:text-blue-300">
            <CreditCard className="w-4 h-4 shrink-0 text-blue-500" aria-hidden="true" />
            <span>Credit Card Repayment</span>
          </div>
          <span className="text-[10px] font-bold text-emerald-500 bg-emerald-500/15 px-2 py-0.5 rounded-full">
            Reduces Debt
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          Transfers funds from <strong>{account || "bank"}</strong> to pay down <strong>{toAccount}</strong> debt. Does not create an extra expense.
        </p>
        <button
          type="button"
          onClick={onOpenDetailedPayment}
          className="mt-0.5 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 w-fit cursor-pointer"
        >
          <span>Open Detailed Credit Card Payment Form</span>
          <ArrowRight className="w-3 h-3" />
        </button>
      </div>
    );
  }

  if (txType === "Income" && isCreditCardSource) {
    return (
      <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex flex-col gap-2 animate-in fade-in slide-in-from-top-1 duration-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <CreditCard className="w-4 h-4 shrink-0 text-emerald-500" aria-hidden="true" />
            <span>Card Credit / Refund</span>
          </div>
          <span className="text-[10px] font-bold text-emerald-600 bg-emerald-500/15 px-2 py-0.5 rounded-full">
            Reduces Debt
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground leading-snug">
          Credit applied to <strong>{account}</strong>. Lowers your outstanding card liability.
        </p>
        <div className="flex items-center gap-1.5 pt-0.5">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mr-1">
            Type:
          </span>
          {(["refund", "cashback"] as const).map((t) => (
            <button
              key={t}
              type="button"
              disabled={isPoolLocked}
              onClick={() => !isPoolLocked && setCreditCardTxType(t)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[10px] font-bold capitalize transition-all",
                creditCardTxType === t
                  ? "bg-emerald-600 text-white shadow-xs font-black"
                  : "bg-card text-muted-foreground hover:bg-muted border border-border/60",
                isPoolLocked && "opacity-60 cursor-not-allowed"
              )}
            >
              {t === "refund" ? "↩️ Refund" : "🎁 Cashback"}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return null;
}
