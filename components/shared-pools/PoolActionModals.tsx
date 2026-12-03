"use client";

import { motion } from "framer-motion";
import { AlertTriangle, X } from "lucide-react";
import CustomDatePicker from "@/components/CustomDatePicker";
import CustomSelect from "@/components/CustomSelect";
import { isValidUuid } from "@/lib/utils";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import type { Account, SharedPool, SharedPoolMember } from "@/lib/types";
import type { CycleSplitCentsResult } from "@/lib/sharedPools";

export function DepositPoolModal({
  depositModal,
  setDepositModal,
  accountById,
  accentColor,
  busyKey,
  onConfirm,
}: {
  depositModal: { pool: SharedPool; member: SharedPoolMember; amount: string; date: string; note: string };
  setDepositModal: React.Dispatch<React.SetStateAction<{ pool: SharedPool; member: SharedPoolMember; amount: string; date: string; note: string } | null>>;
  accountById: Map<string, Account>;
  accentColor: string;
  busyKey: string | null;
  onConfirm: () => void;
}) {
  useBackButtonDismiss(true, () => setDepositModal(null));

  return (
    <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-4 bg-black/60 backdrop-blur-sm">
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        role="dialog"
        aria-modal="true"
        className="bg-card w-full max-w-md rounded-t-[2rem] md:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
          <div>
            <h3 className="font-black text-base">Record Friend Deposit</h3>
            <p className="text-xs text-muted-foreground">
              {depositModal.member.memberName} →{" "}
              {accountById.get(depositModal.pool.holdingAccountId)?.name || "Holding Account"}
            </p>
          </div>
          <button type="button" onClick={() => setDepositModal(null)} className="p-1.5 rounded-full hover:bg-muted text-muted-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
          <div className="space-y-3">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Amount
              </label>
              <input
                type="number"
                step="0.01"
                value={depositModal.amount}
                onChange={(e) => setDepositModal((prev) => (prev ? { ...prev, amount: e.target.value } : null))}
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
              />
            </div>
            <CustomDatePicker
              label="Deposit Date"
              value={depositModal.date}
              onChange={(d) => setDepositModal((prev) => (prev ? { ...prev, date: d } : null))}
              accentColor={accentColor}
            />
            <input
              type="text"
              placeholder="Optional note (e.g. DuitNow transfer)"
              value={depositModal.note}
              onChange={(e) => setDepositModal((prev) => (prev ? { ...prev, note: e.target.value } : null))}
              className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-xs font-semibold outline-none border border-border/50"
            />
          </div>

          <p className="text-[11px] text-muted-foreground bg-muted/40 p-2.5 rounded-xl">
            Increases holding cash &amp; Friends&apos; Reserve equally — excluded from personal Income &amp; Net Worth.
          </p>
        </div>

        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
          <button
            type="button"
            disabled={busyKey === `deposit-${depositModal.member.id}`}
            onClick={onConfirm}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
            style={{ backgroundColor: accentColor || "#0d9488" }}
          >
            {busyKey === `deposit-${depositModal.member.id}` ? "Saving..." : "Confirm Deposit"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export function PrefundPoolModal({
  prefundModal,
  setPrefundModal,
  liquidAccounts,
  accountById,
  accentColor,
  busyKey,
  onConfirm,
}: {
  prefundModal: { pool: SharedPool; sourceAccountId: string; amount: string; date: string; note: string };
  setPrefundModal: React.Dispatch<React.SetStateAction<{ pool: SharedPool; sourceAccountId: string; amount: string; date: string; note: string } | null>>;
  liquidAccounts: Account[];
  accountById: Map<string, Account>;
  accentColor: string;
  busyKey: string | null;
  onConfirm: () => void;
}) {
  useBackButtonDismiss(true, () => setPrefundModal(null));

  return (
    <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-4 bg-black/60 backdrop-blur-sm">
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        role="dialog"
        aria-modal="true"
        className="bg-card w-full max-w-md rounded-t-[2rem] md:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
          <div>
            <h3 className="font-black text-base">Fund My Annual Share</h3>
            <p className="text-xs text-muted-foreground">
              Transfer into {accountById.get(prefundModal.pool.holdingAccountId)?.name || "Holding Account"}
            </p>
          </div>
          <button type="button" onClick={() => setPrefundModal(null)} className="p-1.5 rounded-full hover:bg-muted text-muted-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
          <div className="space-y-3">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Source Account
              </label>
              <CustomSelect
                value={prefundModal.sourceAccountId}
                onChange={(val) => setPrefundModal((prev) => (prev ? { ...prev, sourceAccountId: val } : null))}
                options={liquidAccounts
                  .filter((a) => isValidUuid(a.id))
                  .map((a) => ({
                    value: a.id!,
                    label:
                      a.id === prefundModal.pool.holdingAccountId
                        ? `${a.name} (Earmark existing balance)`
                        : `${a.name} (${a.currencyCode})`,
                  }))}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Amount
              </label>
              <input
                type="number"
                step="0.01"
                value={prefundModal.amount}
                onChange={(e) => setPrefundModal((prev) => (prev ? { ...prev, amount: e.target.value } : null))}
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
              />
            </div>
            <CustomDatePicker
              label="Transfer Date"
              value={prefundModal.date}
              onChange={(d) => setPrefundModal((prev) => (prev ? { ...prev, date: d } : null))}
              accentColor={accentColor}
            />
            <input
              type="text"
              placeholder="Optional note"
              value={prefundModal.note}
              onChange={(e) => setPrefundModal((prev) => (prev ? { ...prev, note: e.target.value } : null))}
              className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-xs font-semibold outline-none border border-border/50"
            />
          </div>

          <p className="text-[11px] text-muted-foreground bg-muted/40 p-2.5 rounded-xl">
            {prefundModal.sourceAccountId === prefundModal.pool.holdingAccountId
              ? "Earmarks funds already inside your holding account without creating a transfer."
              : "Records an internal transfer (not an expense). Your expense is recognized monthly as cycles bill."}
          </p>
        </div>

        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
          <button
            type="button"
            disabled={busyKey === `prefund-${prefundModal.pool.id}`}
            onClick={onConfirm}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
            style={{ backgroundColor: accentColor || "#0d9488" }}
          >
            {busyKey === `prefund-${prefundModal.pool.id}` ? "Saving..." : "Confirm Pre-Fund"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export function LogCycleModal({
  cycleModal,
  setCycleModal,
  cycleModalSplit,
  accountById,
  currency,
  accentColor,
  busyKey,
  formatCurrency,
  onConfirm,
}: {
  cycleModal: { pool: SharedPool; date: string; overrideCost: string; note: string };
  setCycleModal: React.Dispatch<React.SetStateAction<{ pool: SharedPool; date: string; overrideCost: string; note: string } | null>>;
  cycleModalSplit: CycleSplitCentsResult;
  accountById: Map<string, Account>;
  currency: string;
  accentColor: string;
  busyKey: string | null;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
  onConfirm: () => void;
}) {
  useBackButtonDismiss(true, () => setCycleModal(null));
  const cyclePoolCur = accountById.get(cycleModal.pool.holdingAccountId)?.currencyCode || currency;
  return (
    <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-4 bg-black/60 backdrop-blur-sm">
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        role="dialog"
        aria-modal="true"
        className="bg-card w-full max-w-md rounded-t-[2rem] md:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
          <div>
            <h3 className="font-black text-base">
              Log Cycle {cycleModal.pool.cyclesCompleted + 1}/{cycleModal.pool.cyclesTotal}
            </h3>
            <p className="text-xs text-muted-foreground">
              Billed to {accountById.get(cycleModal.pool.billingAccountId)?.name || "Billing Account"}
            </p>
          </div>
          <button type="button" onClick={() => setCycleModal(null)} className="p-1.5 rounded-full hover:bg-muted text-muted-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
          <div className="p-3.5 rounded-2xl bg-muted/40 border border-border/40 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">My Personal Expense:</span>
              <span className="font-black text-rose-500">
                {formatCurrency(cycleModalSplit.userShareCents / 100, cyclePoolCur)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Friends&apos; Pool Drawdown:</span>
              <span className="font-black text-teal-600 dark:text-teal-400">
                {formatCurrency(cycleModalSplit.friendsShareCents / 100, cyclePoolCur)}
              </span>
            </div>
            <div className="flex justify-between pt-1 border-t border-border/40">
              <span className="font-bold text-foreground">Total Card / Bill Charge:</span>
              <span className="font-black text-foreground">
                {formatCurrency(cycleModalSplit.cycleCostCents / 100, cyclePoolCur)}
              </span>
            </div>
          </div>

          {cycleModalSplit.shortfallCents > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Friends&apos; reserve is short by {formatCurrency(cycleModalSplit.shortfallCents / 100, cyclePoolCur)}. The uncovered amount is absorbed into your personal share until friends top up.
              </span>
            </div>
          )}

          <div className="space-y-3">
            <CustomDatePicker
              label="Billing Date"
              value={cycleModal.date}
              onChange={(d) => setCycleModal((prev) => (prev ? { ...prev, date: d } : null))}
              accentColor={accentColor}
            />
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Cycle Bill Amount
              </label>
              <input
                type="number"
                step="0.01"
                value={cycleModal.overrideCost}
                onChange={(e) => setCycleModal((prev) => (prev ? { ...prev, overrideCost: e.target.value } : null))}
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none border border-border/50"
              />
            </div>
            <input
              type="text"
              placeholder="Optional note"
              value={cycleModal.note}
              onChange={(e) => setCycleModal((prev) => (prev ? { ...prev, note: e.target.value } : null))}
              className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-xs font-semibold outline-none border border-border/50"
            />
          </div>
        </div>

        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
          <button
            type="button"
            disabled={busyKey === `cycle-${cycleModal.pool.id}`}
            onClick={onConfirm}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
            style={{ backgroundColor: accentColor || "#0d9488" }}
          >
            {busyKey === `cycle-${cycleModal.pool.id}` ? "Logging..." : "Confirm & Log Bill"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
