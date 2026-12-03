"use client";

import { motion } from "framer-motion";
import { ShieldCheck, X } from "lucide-react";
import CustomSelect from "@/components/CustomSelect";
import { isValidUuid } from "@/lib/utils";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import type { Account, PoolFundingMode } from "@/lib/types";
import type { PoolSchedulePreview } from "@/lib/sharedPools";

export default function CreatePoolModal({
  poolName,
  setPoolName,
  poolCategory,
  setPoolCategory,
  holdingAccountId,
  setHoldingAccountId,
  billingAccountId,
  setBillingAccountId,
  fundingMode,
  setFundingMode,
  cycleCost,
  setCycleCost,
  cyclesTotal,
  setCyclesTotal,
  totalMembers,
  setTotalMembers,
  userSlots,
  setUserSlots,
  billingDay,
  setBillingDay,
  friendInputs,
  setFriendInputs,
  syncFriendListSize,
  categories,
  liquidAccounts,
  activeAccounts,
  accountById,
  currency,
  accentColor,
  createPreview,
  busyKey,
  formatCurrency,
  onClose,
  onSubmit,
}: {
  poolName: string;
  setPoolName: (v: string) => void;
  poolCategory: string;
  setPoolCategory: (v: string) => void;
  holdingAccountId: string;
  setHoldingAccountId: (v: string) => void;
  billingAccountId: string;
  setBillingAccountId: (v: string) => void;
  fundingMode: PoolFundingMode;
  setFundingMode: (v: PoolFundingMode) => void;
  cycleCost: string;
  setCycleCost: (v: string) => void;
  cyclesTotal: string;
  setCyclesTotal: (v: string) => void;
  totalMembers: string;
  setTotalMembers: (v: string) => void;
  userSlots: string;
  setUserSlots: (v: string) => void;
  billingDay: string;
  setBillingDay: (v: string) => void;
  friendInputs: Array<{ name: string; slots: number }>;
  setFriendInputs: React.Dispatch<React.SetStateAction<Array<{ name: string; slots: number }>>>;
  syncFriendListSize: (nextTotalStr: string, nextUserStr: string) => void;
  categories: string[];
  liquidAccounts: Account[];
  activeAccounts: Account[];
  accountById: Map<string, Account>;
  currency: string;
  accentColor: string;
  createPreview: PoolSchedulePreview;
  busyKey: string | null;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
  onClose: () => void;
  onSubmit: () => void;
}) {
  useBackButtonDismiss(true, onClose);

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-pool-title"
        className="bg-card w-full max-w-lg rounded-t-[2rem] sm:rounded-[2rem] shadow-heavy border border-border/50 max-h-[90dvh] flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-6 py-4 border-b border-border/30 flex items-center justify-between bg-muted/20">
          <div>
            <h2 id="create-pool-title" className="text-lg font-black">
              New Shared Pool
            </h2>
            <p className="text-[11px] text-muted-foreground font-medium">
              Isolate prepaid subscription reserves
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-full hover:bg-muted text-muted-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Pool Name
              </label>
              <input
                type="text"
                value={poolName}
                onChange={(e) => setPoolName(e.target.value)}
                placeholder="e.g. Spotify Family"
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-sm font-semibold outline-none border border-border/50"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Expense Category
              </label>
              <CustomSelect
                value={poolCategory}
                onChange={setPoolCategory}
                options={categories}
                size="md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Holding Account (Reserve)
              </label>
              <CustomSelect
                value={holdingAccountId}
                onChange={setHoldingAccountId}
                options={liquidAccounts
                  .filter((a) => isValidUuid(a.id))
                  .map((a) => ({
                    value: a.id!,
                    label: `${a.name} (${a.currencyCode})`,
                  }))}
                placeholder="Select holding account"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Billing Account (Auto-Debit)
              </label>
              <CustomSelect
                value={billingAccountId}
                onChange={setBillingAccountId}
                options={activeAccounts
                  .filter((a) => isValidUuid(a.id))
                  .map((a) => ({
                    value: a.id!,
                    label: `${a.name} (${a.currencyCode})`,
                    badge: a.kind === "credit_card" ? "Card" : undefined,
                  }))}
                placeholder="Select billing account"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
              Funding Mode
            </label>
            <div className="grid grid-cols-2 gap-2 bg-muted p-1 rounded-2xl">
              {(
                [
                  { key: "full_prefund", label: "Full Pre-Fund (Friends + Me)" },
                  { key: "friends_only", label: "Friends Reserve Only" },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setFundingMode(m.key)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold transition-all ${
                    fundingMode === m.key
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Cycle Cost
              </label>
              <input
                type="number"
                step="0.01"
                value={cycleCost}
                onChange={(e) => setCycleCost(e.target.value)}
                className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Cycles
              </label>
              <input
                type="number"
                min="1"
                value={cyclesTotal}
                onChange={(e) => setCyclesTotal(e.target.value)}
                className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Total Slots
              </label>
              <input
                type="number"
                min="2"
                value={totalMembers}
                onChange={(e) => {
                  setTotalMembers(e.target.value);
                  syncFriendListSize(e.target.value, userSlots);
                }}
                className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                My Slots
              </label>
              <input
                type="number"
                min="1"
                value={userSlots}
                onChange={(e) => {
                  setUserSlots(e.target.value);
                  syncFriendListSize(totalMembers, e.target.value);
                }}
                className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
              Billing Day of Month (1–31)
            </label>
            <input
              type="number"
              min="1"
              max="31"
              value={billingDay}
              onChange={(e) => setBillingDay(e.target.value)}
              className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
              Friend Members ({friendInputs.reduce((s, f) => s + f.slots, 0)} slots)
            </label>
            <div className="space-y-2">
              {friendInputs.map((f, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={f.name}
                    onChange={(e) =>
                      setFriendInputs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                      )
                    }
                    placeholder={`Friend ${idx + 1}`}
                    className="flex-1 bg-muted px-3 py-2 rounded-xl text-xs font-semibold outline-none border border-border/50"
                  />
                  <input
                    type="number"
                    min="1"
                    value={f.slots}
                    onChange={(e) =>
                      setFriendInputs((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, slots: Math.max(1, Number(e.target.value) || 1) } : item
                        )
                      )
                    }
                    aria-label={`Slots for ${f.name}`}
                    className="w-20 bg-muted px-3 py-2 rounded-xl text-xs font-bold text-center outline-none border border-border/50"
                  />
                  <span className="text-[10px] font-bold text-muted-foreground">slot(s)</span>
                </div>
              ))}
            </div>
          </div>

          {(() => {
            const createPoolCur = accountById.get(holdingAccountId)?.currencyCode || currency;
            return (
              <div className="p-3.5 rounded-2xl bg-teal-500/10 border border-teal-500/20 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-black text-teal-700 dark:text-teal-300">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Exact Cent Reconciliation Preview</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Per-slot total ({cyclesTotal} cycles):</span>
                  <span className="font-bold font-mono">
                    {formatCurrency(createPreview.perSlotTotalCents / 100, createPoolCur)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Friends&apos; total deposit:</span>
                  <span className="font-bold font-mono">
                    {formatCurrency(createPreview.friendsAnnualTotalCents / 100, createPoolCur)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">My total share:</span>
                  <span className="font-bold font-mono">
                    {formatCurrency(createPreview.userAnnualTotalCents / 100, createPoolCur)}
                  </span>
                </div>
                <div className="pt-1 border-t border-teal-500/20 text-[11px] text-muted-foreground">
                  {createPreview.hasAlternatingSplit ? (
                    <span>
                      Monthly split alternates{" "}
                      <strong className="text-foreground">
                        {formatCurrency(createPreview.oddCycleUserCents / 100, createPoolCur)} /{" "}
                        {formatCurrency(createPreview.evenCycleUserCents / 100, createPoolCur)}
                      </strong>{" "}
                      (me) and{" "}
                      <strong className="text-foreground">
                        {formatCurrency(createPreview.oddCycleFriendsCents / 100, createPoolCur)} /{" "}
                        {formatCurrency(createPreview.evenCycleFriendsCents / 100, createPoolCur)}
                      </strong>{" "}
                      (friends) to reconcile exact{" "}
                      {formatCurrency(createPreview.totalPoolCostCents / 100, createPoolCur)}.
                    </span>
                  ) : (
                    <span>
                      Monthly split:{" "}
                      <strong className="text-foreground">
                        {formatCurrency(createPreview.oddCycleUserCents / 100, createPoolCur)}
                      </strong>{" "}
                      (me) +{" "}
                      <strong className="text-foreground">
                        {formatCurrency(createPreview.oddCycleFriendsCents / 100, createPoolCur)}
                      </strong>{" "}
                      (friends).
                    </span>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
          <button
            type="button"
            disabled={busyKey === "create-pool"}
            onClick={onSubmit}
            className="w-full py-3.5 rounded-2xl text-sm font-bold text-white shadow-soft active:scale-[0.98] transition-all disabled:opacity-50"
            style={{ backgroundColor: accentColor || "#0d9488" }}
          >
            {busyKey === "create-pool" ? "Creating..." : "Create Shared Pool"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
