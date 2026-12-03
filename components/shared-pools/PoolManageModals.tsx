"use client";

import { motion } from "framer-motion";
import { Calendar, X } from "lucide-react";
import CustomSelect from "@/components/CustomSelect";
import { computeNextBillingDate } from "@/lib/sharedPools";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import type { SharedPool } from "@/lib/types";

export function EditPoolSettingsModal({
  editPoolModal,
  setEditPoolModal,
  categories,
  accentColor,
  busyKey,
  onConfirm,
}: {
  editPoolModal: {
    pool: SharedPool;
    name: string;
    category: string;
    billingDay: string;
    newCost: string;
    adjustExpectations: boolean;
  };
  setEditPoolModal: React.Dispatch<
    React.SetStateAction<{
      pool: SharedPool;
      name: string;
      category: string;
      billingDay: string;
      newCost: string;
      adjustExpectations: boolean;
    } | null>
  >;
  categories: string[];
  accentColor: string;
  busyKey: string | null;
  onConfirm: () => void;
}) {
  useBackButtonDismiss(true, () => setEditPoolModal(null));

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
            <h3 className="font-black text-base">Edit Pool Settings</h3>
            <p className="text-xs text-muted-foreground">
              Update billing day or cost for remaining{" "}
              {editPoolModal.pool.cyclesTotal - editPoolModal.pool.cyclesCompleted} cycle(s)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditPoolModal(null)}
            className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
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
                value={editPoolModal.name}
                onChange={(e) =>
                  setEditPoolModal((prev) => (prev ? { ...prev, name: e.target.value } : null))
                }
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none border border-border/50"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Expense Category
              </label>
              <CustomSelect
                value={editPoolModal.category}
                onChange={(val) =>
                  setEditPoolModal((prev) => (prev ? { ...prev, category: val } : null))
                }
                options={categories}
                size="md"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Billing Day (1–31)
              </label>
              <input
                type="number"
                min="1"
                max="31"
                value={editPoolModal.billingDay}
                onChange={(e) =>
                  setEditPoolModal((prev) => (prev ? { ...prev, billingDay: e.target.value } : null))
                }
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                Cycle Cost
              </label>
              <input
                type="number"
                step="0.01"
                value={editPoolModal.newCost}
                onChange={(e) =>
                  setEditPoolModal((prev) => (prev ? { ...prev, newCost: e.target.value } : null))
                }
                className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
              />
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground bg-muted/40 px-3 py-2 rounded-xl flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span>
              Next scheduled bill:{" "}
              <strong className="text-foreground">
                {computeNextBillingDate(
                  Math.min(31, Math.max(1, Math.floor(Number(editPoolModal.billingDay) || 1))),
                  editPoolModal.pool.lastBilledAt
                )}
              </strong>
            </span>
          </p>

          {Math.abs((Number(editPoolModal.newCost) || 0) - editPoolModal.pool.totalCycleCost) > 0.001 && (
            <label className="flex items-center gap-2.5 text-xs font-semibold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={editPoolModal.adjustExpectations}
                onChange={(e) =>
                  setEditPoolModal((prev) =>
                    prev ? { ...prev, adjustExpectations: e.target.checked } : null
                  )
                }
                className="w-4 h-4 rounded border-border"
              />
              <span>Recalculate member expected totals so friends see top-up due</span>
            </label>
          )}
        </div>

        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
          <button
            type="button"
            disabled={busyKey === `edit-pool-${editPoolModal.pool.id}`}
            onClick={onConfirm}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
            style={{ backgroundColor: accentColor || "#0d9488" }}
          >
            {busyKey === `edit-pool-${editPoolModal.pool.id}` ? "Saving..." : "Save Pool Settings"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export function DeletePoolModal({
  deletePoolModal,
  setDeletePoolModal,
  busyKey,
  onConfirm,
}: {
  deletePoolModal: { pool: SharedPool; paidMembersCount: number; mode: "keep_history" | "reverse_all" };
  setDeletePoolModal: React.Dispatch<
    React.SetStateAction<{
      pool: SharedPool;
      paidMembersCount: number;
      mode: "keep_history" | "reverse_all";
    } | null>
  >;
  busyKey: string | null;
  onConfirm: () => void;
}) {
  useBackButtonDismiss(true, () => setDeletePoolModal(null));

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
            <h3 className="font-black text-base text-rose-500">
              Delete &quot;{deletePoolModal.pool.name}&quot;
            </h3>
            <p className="text-xs text-muted-foreground">
              {deletePoolModal.pool.cyclesCompleted}/{deletePoolModal.pool.cyclesTotal} cycles ·{" "}
              {deletePoolModal.paidMembersCount} paid member(s)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDeletePoolModal(null)}
            className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-3">
          <p className="text-xs text-muted-foreground leading-relaxed">
            This pool already has recorded deposits or billing cycles. Choose how to handle its ledger transactions:
          </p>

          <button
            type="button"
            onClick={() =>
              setDeletePoolModal((prev) => (prev ? { ...prev, mode: "reverse_all" } : null))
            }
            className={`w-full text-left p-3.5 rounded-2xl border transition-all space-y-1 cursor-pointer ${
              deletePoolModal.mode === "reverse_all"
                ? "border-rose-500 bg-rose-500/10"
                : "border-border/50 bg-muted/30 hover:bg-muted/60"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-foreground">Delete &amp; Reverse All Entries</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500">
                Best for mistakes
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Soft-deletes all pool deposits, prefunds, and cycle charges, restoring account balances as if the pool never existed.
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDeletePoolModal((prev) => (prev ? { ...prev, mode: "keep_history" } : null))
            }
            className={`w-full text-left p-3.5 rounded-2xl border transition-all space-y-1 cursor-pointer ${
              deletePoolModal.mode === "keep_history"
                ? "border-primary bg-primary/10"
                : "border-border/50 bg-muted/30 hover:bg-muted/60"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-foreground">Delete Pool &amp; Keep Transactions</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                Best for completed
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Removes the pool and frees reserved cash while keeping all past bank and card transactions intact in History.
            </p>
          </button>
        </div>

        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md flex gap-2">
          <button
            type="button"
            onClick={() => setDeletePoolModal(null)}
            className="flex-1 py-3 rounded-2xl text-sm font-bold bg-muted hover:bg-border text-foreground transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busyKey === `delete-${deletePoolModal.pool.id}`}
            onClick={onConfirm}
            className="flex-1 py-3 rounded-2xl text-sm font-bold bg-rose-500 hover:bg-rose-600 text-white shadow-soft disabled:opacity-50"
          >
            {busyKey === `delete-${deletePoolModal.pool.id}`
              ? "Deleting..."
              : deletePoolModal.mode === "reverse_all"
                ? "Reverse & Delete"
                : "Delete Pool"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
