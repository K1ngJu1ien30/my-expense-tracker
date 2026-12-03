"use client";

import { motion, AnimatePresence } from "framer-motion";
import { Archive, ShieldAlert, Trash2 } from "lucide-react";
import type { Account } from "@/lib/types";
import type { AccountDependencyResult } from "@/lib/accountIntegrity";

export function AccountDeleteGuardModals({
  blockedDep,
  onCloseBlocked,
  onArchiveBlocked,
  emptyDeleteTarget,
  isDeletingEmpty,
  onCloseEmpty,
  onConfirmEmptyDelete,
}: {
  blockedDep: { account: Account; dep: AccountDependencyResult } | null;
  onCloseBlocked: () => void;
  onArchiveBlocked: (accountName: string) => void;
  emptyDeleteTarget: Account | null;
  isDeletingEmpty: boolean;
  onCloseEmpty: () => void;
  onConfirmEmptyDelete: () => void;
}) {
  return (
    <>
      <AnimatePresence>
        {blockedDep && (
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="blocked-dep-title"
            aria-describedby="blocked-dep-desc"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-card w-full max-w-sm rounded-[2rem] shadow-heavy border border-amber-500/30 p-6 space-y-4 text-foreground relative overflow-hidden"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-full inline-block mb-0.5">
                    Financial History Protected
                  </span>
                  <h3 id="blocked-dep-title" className="text-base font-bold leading-tight">
                    Cannot Delete &quot;{blockedDep.account.name}&quot;
                  </h3>
                </div>
              </div>

              <div id="blocked-dep-desc" className="space-y-2.5 text-xs text-muted-foreground leading-relaxed">
                <p>
                  This account is linked to <strong className="text-foreground">{blockedDep.dep.breakdownText}</strong>. Permanently deleting it would break your transaction ledger, expense charts, and financial reports.
                </p>
                <div className="p-3 bg-muted/40 rounded-xl border border-border/50 text-[11px] space-y-1">
                  <span className="font-bold text-foreground block">
                    💡 Why Archive is Recommended:
                  </span>
                  <p>
                    Archiving safely hides this account from daily spending, transaction forms, and your active wallet while keeping all past records 100% accurate.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                {!blockedDep.account.isArchived && (
                  <button
                    type="button"
                    onClick={() => onArchiveBlocked(blockedDep.account.name)}
                    className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive &quot;{blockedDep.account.name}&quot; (Recommended)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCloseBlocked}
                  className="w-full py-2 px-4 bg-muted hover:bg-border/60 text-muted-foreground hover:text-foreground rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Keep Account
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {emptyDeleteTarget && (
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="empty-del-title"
            aria-describedby="empty-del-desc"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-card w-full max-w-sm rounded-[2rem] shadow-heavy border border-rose-500/30 p-6 space-y-4 text-foreground relative overflow-hidden"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full inline-block mb-0.5">
                    Empty Account Verified
                  </span>
                  <h3 id="empty-del-title" className="text-base font-bold leading-tight">
                    Delete &quot;{emptyDeleteTarget.name}&quot;?
                  </h3>
                </div>
              </div>

              <p id="empty-del-desc" className="text-xs text-muted-foreground leading-relaxed">
                This account has 0 transactions, 0 statements, and 0 recurring bills. It can be safely deleted without affecting any historical reports.
              </p>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDeletingEmpty}
                  onClick={onCloseEmpty}
                  className="flex-1 py-2.5 bg-muted hover:bg-border/60 text-muted-foreground hover:text-foreground rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingEmpty}
                  onClick={onConfirmEmptyDelete}
                  className="flex-1 py-2.5 bg-rose-500 hover:bg-rose-600 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                >
                  {isDeletingEmpty ? (
                    <span>Deleting...</span>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
