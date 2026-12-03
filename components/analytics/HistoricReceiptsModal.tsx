"use client";

import { motion } from "framer-motion";
import { X, Receipt } from "lucide-react";
import { NativeHaptics } from "@/lib/haptics";
import { useBackButtonDismiss } from "@/lib/modalBackStack";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function HistoricReceiptsModal({
  availableHistoricMonths,
  onSelectMonth,
  onClose,
  formatCurrency,
}: {
  availableHistoricMonths: Array<{ year: number; month: number; count: number; total: number }>;
  onSelectMonth: (year: number, month: number) => void;
  onClose: () => void;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
}) {
  const now = new Date();

  useBackButtonDismiss(true, onClose);

  return (
    <div className="fixed inset-0 z-[200] flex items-end md:items-center justify-center md:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 10 }}
        className="relative z-10 w-full max-w-sm bg-card border border-border/70 rounded-t-[2rem] md:rounded-3xl shadow-heavy p-5 pb-[calc(1.25rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] md:pb-5 space-y-4 text-foreground overflow-hidden max-h-[88dvh] flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-border/40 pb-3">
          <div>
            <h3 className="font-black text-foreground text-base">Historic Receipts</h3>
            <p className="text-[11px] text-muted-foreground font-semibold mt-0.5">
              Select a month to view or export receipt
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[320px] overflow-y-auto space-y-2 pr-1 hide-scrollbar">
          {availableHistoricMonths.map((item) => {
            const label = `${MONTH_NAMES[item.month]} ${item.year}`;
            const isCurrent = item.year === now.getFullYear() && item.month === now.getMonth();

            return (
              <button
                key={`${item.year}-${item.month}`}
                type="button"
                onClick={() => {
                  NativeHaptics.lightTick();
                  onSelectMonth(item.year, item.month);
                }}
                className="w-full p-3 rounded-2xl bg-muted/40 hover:bg-muted/80 border border-border/40 flex items-center justify-between transition-colors text-left group active:scale-95"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center font-bold text-xs">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      {label}
                      {isCurrent && (
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                          Current
                        </span>
                      )}
                    </p>
                    <p className="text-[10px] text-muted-foreground font-medium mt-0.5">
                      {item.count > 0 ? `${item.count} expenses logged` : "No expenses"}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs font-black text-foreground">
                    {formatCurrency(item.total)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-2xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs transition-colors"
        >
          Close
        </button>
      </motion.div>
    </div>
  );
}
