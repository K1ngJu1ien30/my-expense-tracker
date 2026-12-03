"use client";

import { Settings, X, Bell, Sliders, ChevronRight, Receipt } from "lucide-react";
import { cn } from "@/lib/utils";
import { NativeHaptics } from "@/lib/haptics";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import { BACKDROP_TRANSITION, SHEET_VARIANTS } from "@/lib/motion";
import { motion } from "framer-motion";
import { APR_TIER_PRESETS } from "@/lib/interestEngine";
import type { Account, CreditCardDetails } from "@/lib/types";

export default function CardSettingsSheet({
  activeCard,
  apr,
  onClose,
  updateCreditCardDetails,
  triggerToast,
  onOpenCashbackRules,
  onOpenFinanceCharge,
}: {
  activeCard: Account;
  apr: number;
  onClose: () => void;
  updateCreditCardDetails: (accountId: string, patch: Partial<CreditCardDetails>) => Promise<void>;
  triggerToast: (msg: string) => void;
  onOpenCashbackRules: () => void;
  onOpenFinanceCharge: () => void;
}) {
  useBackButtonDismiss(true, onClose);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-settings-sheet-title"
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={BACKDROP_TRANSITION}
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-black/50"
      />
      <motion.div
        variants={SHEET_VARIANTS}
        initial="initial"
        animate="animate"
        exit="exit"
        className="relative z-10 bg-card glass-modal w-full max-w-lg rounded-t-[2rem] sm:rounded-[2.5rem] border border-border/70 shadow-heavy overflow-hidden flex flex-col max-h-[88dvh] will-change-transform"
      >
        <div className="px-5 py-4 border-b border-border/40 bg-muted/20 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="cc-settings-sheet-title" className="text-base font-black text-foreground truncate">
                Card Settings
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                {activeCard.name}
                {activeCard.cardDetails?.cardLastFour ? ` ••${activeCard.cardDetails.cardLastFour}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close card settings"
            className="p-2 rounded-full hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 pb-[calc(1.25rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-6 space-y-5 overflow-y-auto hide-scrollbar">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold text-foreground">Payment Reminder Window</span>
              </div>
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                {activeCard.cardDetails?.reminderDaysBefore ?? 3}d before due
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[1, 3, 5, 7, 14].map((days) => {
                const isSelected = (activeCard.cardDetails?.reminderDaysBefore ?? 3) === days;
                return (
                  <button
                    key={days}
                    type="button"
                    onClick={async () => {
                      NativeHaptics.lightTick();
                      await updateCreditCardDetails(activeCard.id || activeCard.name, {
                        reminderDaysBefore: days,
                      });
                      triggerToast(
                        `Reminder set to ${days} day${days > 1 ? "s" : ""} before due date`
                      );
                    }}
                    className={cn(
                      "py-2 px-1 text-center rounded-2xl text-xs font-bold transition-all cursor-pointer border",
                      isSelected
                        ? "bg-primary text-white border-primary shadow-soft"
                        : "bg-muted/40 hover:bg-muted text-muted-foreground border-border/60"
                    )}
                  >
                    {days}d
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-border/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">Card APR Tier</span>
              <span className="text-[11px] font-mono text-muted-foreground">
                {apr.toFixed(1)}% p.a.
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {APR_TIER_PRESETS.map((p) => {
                const isSelected = apr === p.apr;
                return (
                  <button
                    key={p.tier}
                    type="button"
                    onClick={async () => {
                      NativeHaptics.lightTick();
                      await updateCreditCardDetails(activeCard.id || activeCard.name, {
                        apr: p.apr,
                      });
                      triggerToast(`Updated ${activeCard.name} APR to ${p.apr}% p.a.`);
                    }}
                    className={cn(
                      "p-2.5 rounded-2xl text-center border text-xs font-bold transition-all cursor-pointer",
                      isSelected
                        ? "bg-primary text-white border-primary shadow-xs"
                        : "bg-muted/40 text-muted-foreground border-border/60 hover:bg-muted"
                    )}
                  >
                    <span className="block">{p.apr.toFixed(0)}%</span>
                    <span className="text-[10px] font-normal opacity-75 block">
                      Tier {p.tier}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-border/40">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCashbackRules();
              }}
              className="w-full p-3.5 rounded-2xl bg-muted/30 hover:bg-muted/60 border border-border/60 flex items-center justify-between transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-500 flex items-center justify-center">
                  <Sliders className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <span className="text-xs font-bold text-foreground block">
                    Cashback Rules &amp; Caps
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    Configure category rates &amp; monthly cap
                  </span>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFinanceCharge();
                NativeHaptics.lightTick();
              }}
              className="w-full p-3.5 rounded-2xl bg-muted/30 hover:bg-muted/60 border border-border/60 flex items-center justify-between transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <Receipt className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <span className="text-xs font-bold text-foreground block">
                    Reconcile Bank Charge / Fee
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    Log interest, late fee, or annual fee from statement
                  </span>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
