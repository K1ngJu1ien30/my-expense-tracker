"use client";

import { motion } from "framer-motion";
import {
  Check,
  CreditCard,
  Calendar,
  TrendingUp,
  RotateCcw,
  Trash2,
  Edit3,
  ChevronDown,
  ChevronUp,
  ArrowRightLeft,
} from "lucide-react";
import {
  computeCycleSplitCents,
  computeNextBillingDate,
  computePoolSchedulePreview,
} from "@/lib/sharedPools";
import { roundCurrency } from "@/lib/utils";
import type { Account, SharedPool, SharedPoolCycle, SharedPoolMember } from "@/lib/types";

export default function PoolCard({
  pool,
  holdingAcc,
  billingAcc,
  poolCur,
  members,
  cycles,
  isHistoryExpanded,
  busyKey,
  accentColor,
  formatCurrency,
  onToggleHistory,
  onOpenEdit,
  onDelete,
  onOpenPrefund,
  onOpenDeposit,
  onOpenCycle,
  onSettleBilling,
  onUndoLastCycle,
}: {
  pool: SharedPool;
  holdingAcc?: Account;
  billingAcc?: Account;
  poolCur: string;
  members: SharedPoolMember[];
  cycles: SharedPoolCycle[];
  isHistoryExpanded: boolean;
  busyKey: string | null;
  accentColor: string;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
  onToggleHistory: () => void;
  onOpenEdit: () => void;
  onDelete: (hasAnyActivity: boolean, paidMembersCount: number) => void;
  onOpenPrefund: (selfMember?: SharedPoolMember) => void;
  onOpenDeposit: (member: SharedPoolMember) => void;
  onOpenCycle: () => void;
  onSettleBilling: (lastCycleCost: number) => void;
  onUndoLastCycle: () => void;
}) {
  const selfMember = members.find((m) => m.isSelf);
  const friendMembers = members.filter((m) => !m.isSelf);

  const totalLockedCents =
    Math.round(pool.friendsReserveBalance * 100) +
    Math.round(pool.userPrefundBalance * 100);
  const totalLocked = totalLockedCents / 100;
  const progressPct =
    pool.cyclesTotal > 0 ? Math.min(100, (pool.cyclesCompleted / pool.cyclesTotal) * 100) : 0;
  const nextBillDate =
    pool.status === "completed"
      ? null
      : computeNextBillingDate(pool.billingDay, pool.lastBilledAt);

  const paidMembersCount = members.filter((m) => m.paidAmount > 0).length;
  const hasAnyActivity = pool.cyclesCompleted > 0 || paidMembersCount > 0;
  const nextSplit =
    pool.cyclesCompleted < pool.cyclesTotal
      ? computeCycleSplitCents({
          cycleNumber: pool.cyclesCompleted + 1,
          cyclesTotal: pool.cyclesTotal,
          cycleCostCents: Math.round(pool.totalCycleCost * 100),
          userSlots: pool.userSlots,
          totalMembers: pool.totalMembers,
          friendsReserveCents: Math.round(pool.friendsReserveBalance * 100),
          userPrefundCents: Math.round(pool.userPrefundBalance * 100),
        })
      : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-card rounded-3xl p-4 sm:p-5 border border-border/50 shadow-soft space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base sm:text-lg font-black text-foreground truncate">{pool.name}</h2>
            <span
              className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
                pool.status === "completed"
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : pool.status === "active"
                    ? "bg-teal-500/15 text-teal-600 dark:text-teal-400"
                    : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
              }`}
            >
              {pool.status}
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
              {pool.category}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-medium mt-1">
            Hold: <strong className="text-foreground">{holdingAcc?.name || "Account"}</strong> · Bill:{" "}
            <strong className="text-foreground">{billingAcc?.name || "Account"}</strong> ·{" "}
            {formatCurrency(pool.totalCycleCost, poolCur)}/cycle
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {pool.status !== "completed" && (
            <button
              type="button"
              onClick={onOpenEdit}
              title="Edit pool settings (billing day & cost)"
              aria-label={`Edit settings for ${pool.name}`}
              className="p-2 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            >
              <Edit3 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onDelete(hasAnyActivity, paidMembersCount)}
            disabled={busyKey === `delete-${pool.id}`}
            title="Delete pool"
            aria-label={`Delete ${pool.name}`}
            className="p-2 rounded-xl bg-muted/60 hover:bg-rose-500/15 text-muted-foreground hover:text-rose-500 transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="text-foreground">
            Cycles: {pool.cyclesCompleted} / {pool.cyclesTotal}
          </span>
          {nextBillDate ? (
            <span className="text-muted-foreground flex items-center gap-1 text-[11px]">
              <Calendar className="w-3.5 h-3.5" />
              Next bill: {nextBillDate}
            </span>
          ) : (
            <span className="text-emerald-500 text-[11px]">All cycles completed</span>
          )}
        </div>
        <div className="h-2.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${progressPct}%`,
              backgroundColor: pool.status === "completed" ? "#10b981" : accentColor || "#0d9488",
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-muted/40 p-2.5 rounded-2xl border border-border/30">
          <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
            Friends Reserve
          </p>
          <p className="text-xs sm:text-sm font-black text-foreground tabular-nums mt-0.5">
            {formatCurrency(pool.friendsReserveBalance, poolCur)}
          </p>
        </div>
        <div className="bg-muted/40 p-2.5 rounded-2xl border border-border/30">
          <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
            My Prefund
          </p>
          <p className="text-xs sm:text-sm font-black text-foreground tabular-nums mt-0.5">
            {formatCurrency(pool.userPrefundBalance, poolCur)}
          </p>
        </div>
        <div className="bg-teal-500/10 p-2.5 rounded-2xl border border-teal-500/20">
          <p className="text-[9px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300 truncate">
            Locked in {holdingAcc?.name || "Hold"}
          </p>
          <p className="text-xs sm:text-sm font-black text-teal-600 dark:text-teal-400 tabular-nums mt-0.5">
            {formatCurrency(totalLocked, poolCur)}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
          Member Contributions ({pool.userSlots}/{pool.totalMembers} my slots)
        </p>

        {pool.fundingMode === "full_prefund" && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-muted/30 border border-border/40">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-foreground">
                  {selfMember?.memberName || "Me (My Share)"}
                </span>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                  {pool.userSlots} slot{pool.userSlots > 1 ? "s" : ""}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                Funded:{" "}
                <strong className="text-foreground">
                  {formatCurrency(selfMember?.paidAmount ?? pool.userPrefundBalance, poolCur)}
                </strong>{" "}
                /{" "}
                {formatCurrency(
                  selfMember?.expectedAmount ??
                    computePoolSchedulePreview({
                      totalCycleCost: pool.totalCycleCost,
                      totalMembers: pool.totalMembers,
                      userSlots: pool.userSlots,
                      cyclesTotal: pool.cyclesTotal,
                    }).userAnnualTotalCents / 100,
                  poolCur
                )}
              </p>
            </div>

            {pool.status !== "completed" &&
              (selfMember && selfMember.paidAmount >= selfMember.expectedAmount - 0.005 ? (
                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 px-2.5 py-1 rounded-xl flex items-center gap-1 shrink-0">
                  <Check className="w-3 h-3" />
                  Funded
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenPrefund(selfMember)}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-primary/15 text-primary hover:bg-primary/25 transition-colors shrink-0 cursor-pointer"
                >
                  Fund My Share
                </button>
              ))}
          </div>
        )}

        {friendMembers.map((member) => {
          const remaining = Math.max(0, roundCurrency(member.expectedAmount - member.paidAmount));
          const isPaidFull = remaining <= 0.005;
          return (
            <div
              key={member.id}
              className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-muted/30 border border-border/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-foreground truncate">
                    {member.memberName}
                  </span>
                  {member.slots > 1 && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                      {member.slots} slots
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                  Paid:{" "}
                  <strong className="text-foreground">
                    {formatCurrency(member.paidAmount, poolCur)}
                  </strong>{" "}
                  / {formatCurrency(member.expectedAmount, poolCur)}
                  {!isPaidFull && member.paidAmount > 0 && (
                    <span className="text-amber-600 dark:text-amber-400 font-bold ml-1">
                      ({formatCurrency(remaining, poolCur)} due)
                    </span>
                  )}
                </p>
              </div>

              {isPaidFull ? (
                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 px-2.5 py-1 rounded-xl flex items-center gap-1 shrink-0">
                  <Check className="w-3 h-3" />
                  Paid
                </span>
              ) : pool.status !== "completed" ? (
                <button
                  type="button"
                  onClick={() => onOpenDeposit(member)}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-teal-500/15 text-teal-600 dark:text-teal-400 hover:bg-teal-500/25 transition-colors shrink-0 cursor-pointer"
                >
                  {member.paidAmount > 0 ? "Record Top-Up" : "Mark Paid"}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row gap-2 pt-1">
        {pool.status !== "completed" && (
          <button
            type="button"
            onClick={onOpenCycle}
            className="flex-1 py-2.5 px-3.5 rounded-2xl text-xs font-bold text-white shadow-soft flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
            style={{ backgroundColor: accentColor || "#0d9488" }}
          >
            <TrendingUp className="w-4 h-4" />
            <span>
              Log Cycle {pool.cyclesCompleted + 1}/{pool.cyclesTotal} (
              {formatCurrency(pool.totalCycleCost, poolCur)})
            </span>
          </button>
        )}

        {pool.cyclesCompleted > 0 && billingAcc && holdingAcc && billingAcc.id !== holdingAcc.id && (() => {
          const lastCycleCost = cycles[0]?.cycleCost ?? pool.totalCycleCost;
          return (
            <button
              type="button"
              onClick={() => onSettleBilling(lastCycleCost)}
              className="flex-1 py-2.5 px-3.5 rounded-2xl text-xs font-bold bg-muted hover:bg-border text-foreground flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
            >
              {billingAcc.kind === "credit_card" ? (
                <CreditCard className="w-4 h-4 text-rose-500" />
              ) : (
                <ArrowRightLeft className="w-4 h-4 text-blue-500" />
              )}
              <span>
                Settle {billingAcc.name} ({formatCurrency(lastCycleCost, poolCur)})
              </span>
            </button>
          );
        })()}
      </div>

      {nextSplit && (
        <p className="text-[10px] text-muted-foreground font-medium px-1">
          Next cycle split: My Expense{" "}
          <strong className="text-foreground">
            {formatCurrency(nextSplit.userShareCents / 100, poolCur)}
          </strong>{" "}
          · Friends Drawdown{" "}
          <strong className="text-foreground">
            {formatCurrency(nextSplit.friendsShareCents / 100, poolCur)}
          </strong>
          {nextSplit.shortfallCents > 0 && (
            <span className="text-amber-500 font-bold ml-1">
              (⚠ {formatCurrency(nextSplit.shortfallCents / 100, poolCur)} reserve shortfall)
            </span>
          )}
        </p>
      )}

      {cycles.length > 0 && (
        <div className="pt-2 border-t border-border/30">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onToggleHistory}
              className="text-[11px] font-bold text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer"
            >
              {isHistoryExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>Cycle History ({cycles.length})</span>
            </button>

            <button
              type="button"
              onClick={onUndoLastCycle}
              disabled={busyKey === `undo-${pool.id}`}
              className="text-[11px] font-bold text-rose-500 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Undo Last Cycle</span>
            </button>
          </div>

          {isHistoryExpanded && (
            <div className="mt-2.5 space-y-1.5 max-h-48 overflow-y-auto hide-scrollbar">
              {cycles.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between text-[11px] px-3 py-2 rounded-xl bg-muted/30 border border-border/30"
                >
                  <div>
                    <span className="font-bold text-foreground">
                      Cycle {c.cycleNumber}/{pool.cyclesTotal}
                    </span>
                    <span className="text-muted-foreground ml-2">{c.billingDate}</span>
                  </div>
                  <div className="text-right font-mono">
                    <span className="font-bold text-foreground">
                      {formatCurrency(c.cycleCost, poolCur)}
                    </span>
                    <span className="text-[10px] text-muted-foreground block">
                      Me {formatCurrency(c.userShare, poolCur)} · Pool{" "}
                      {formatCurrency(c.friendsShare, poolCur)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
