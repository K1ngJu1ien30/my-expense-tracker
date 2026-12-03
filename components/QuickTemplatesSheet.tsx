"use client";

import { useMemo, useCallback, useEffect } from "react";
import { Zap } from "lucide-react";
import { motion } from "framer-motion";
import { useAccounts, useAuthPrefs, useLedger, useUIActions } from "@/lib/context";
import { deriveQuickTemplates, type QuickTemplate } from "@/lib/quickTemplates";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import { BACKDROP_TRANSITION, DIALOG_VARIANTS } from "@/lib/motion";

export default function QuickTemplatesSheet({
  onClose,
  onOpenAdd,
}: {
  onClose: () => void;
  onOpenAdd: () => void;
}) {
  const { accentColor, formatCurrency } = useAuthPrefs();
  const { transactions, addTransaction } = useLedger();
  const { accounts, accountObjects } = useAccounts();
  const { triggerToast } = useUIActions();

  const activeColor = accentColor || "#3b82f6";

  useBackButtonDismiss(true, onClose);

  const quickTemplates: QuickTemplate[] = useMemo(
    () => deriveQuickTemplates(transactions),
    [transactions]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleApplyTemplate = useCallback(
    async (tpl: QuickTemplate) => {
      onClose();
      const parsedAmount = Number(tpl.amount);
      if (isNaN(parsedAmount) || !isFinite(parsedAmount) || parsedAmount <= 0) {
        triggerToast("⚠️ Invalid template amount.");
        return;
      }
      const targetAccount = tpl.account || (accounts && accounts[0]) || "Cash";
      const matchedAcc = accountObjects.find(
        (a) => a.name.trim().toLowerCase() === targetAccount.trim().toLowerCase() || a.id === targetAccount
      );
      const res = await addTransaction({
        type: "Expense",
        amount: parsedAmount,
        category: tpl.category || "General",
        account: matchedAcc?.name || targetAccount,
        account_id: matchedAcc?.id,
        credit_card_tx_type: matchedAcc?.kind === "credit_card" ? "purchase" : null,
        note: tpl.note,
        date: new Date().toISOString(),
        status: "cleared",
        is_claimable: false,
        claim_status: "none",
      });
      if (res.success) {
        if (res.status === "synced") {
          triggerToast(`✅ Quick-added ${tpl.category}`);
        } else {
          triggerToast(`⏳ Quick-added ${tpl.category} (Pending Sync)`);
        }
      } else {
        triggerToast(`❌ Failed to quick-add: ${res.error || "Please try again."}`);
      }
    },
    [onClose, addTransaction, triggerToast, accounts, accountObjects]
  );

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center pb-28">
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
        variants={DIALOG_VARIANTS}
        initial="initial"
        animate="animate"
        exit="exit"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-templates-title"
        className="relative w-full max-w-md mx-4 bg-card glass-modal rounded-[2rem] border border-border/50 shadow-heavy p-5 space-y-3 will-change-transform"
      >
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4" style={{ color: activeColor }} aria-hidden="true" />
          <h2
            id="quick-templates-title"
            className="text-sm font-black tracking-wide uppercase text-foreground"
          >
            Quick Add
          </h2>
          <span className="text-[10px] font-bold text-muted-foreground ml-auto">
            Last 30 days
          </span>
        </div>

        {quickTemplates.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm font-semibold text-muted-foreground">
              No repeat patterns yet.
            </p>
            <p className="text-xs text-muted-foreground/70 font-medium mt-1">
              Log a few expenses and they&apos;ll appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {quickTemplates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleApplyTemplate(t)}
                className="text-left bg-muted/40 hover:bg-muted/70 border border-border/40 rounded-2xl px-4 py-3 active:scale-[0.98] transition-all"
                style={{ borderColor: `${activeColor}22` }}
              >
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  {t.category}
                  {t.account && ` · ${t.account}`}
                </p>
                <p className="font-black text-base text-foreground leading-tight mt-0.5">
                  {formatCurrency(t.amount)}
                </p>
                {t.note && (
                  <p className="text-[10px] text-muted-foreground font-medium truncate mt-0.5">
                    {t.note}
                  </p>
                )}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenAdd();
          }}
          className="w-full py-2.5 rounded-xl bg-muted text-foreground font-bold text-xs active:scale-[0.99] transition-transform mt-2"
        >
          Full Form Instead →
        </button>
      </motion.div>
    </div>
  );
}
