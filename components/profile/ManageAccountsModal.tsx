"use client";

import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, Reorder, useDragControls } from "framer-motion";
import {
  X,
  GripVertical,
  Edit2,
  Check,
  Archive,
  Trash2,
  Landmark,
  Wallet,
  Smartphone,
  PiggyBank,
  CreditCard,
  TrendingUp,
  Lock,
} from "lucide-react";
import type { Account, AccountKind, CreditCardDetails } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NativeHaptics } from "@/lib/haptics";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import { BACKDROP_TRANSITION, DIALOG_VARIANTS } from "@/lib/motion";
import { useAccounts, useCreditCards, useLedger, useSharedPoolsContext } from "@/lib/context";
import { NON_CREDIT_CARD_ACCOUNT_KINDS } from "@/lib/hooks/useAccountsState";
import {
  checkAccountDependencies,
  AccountDependencyResult,
} from "@/lib/accountIntegrity";
import { calculateAccountBalances } from "@/lib/balance";
import { computeAccountPoolReserves } from "@/lib/sharedPools";
import { AccountDeleteGuardModals } from "./accounts/AccountDeleteGuardModals";
import { AddAccountSection } from "./accounts/AddAccountSection";

const ACCOUNT_KINDS: {
  kind: AccountKind;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
}[] = [
    { kind: "bank", label: "Bank", icon: Landmark },
    { kind: "cash", label: "Cash", icon: Wallet },
    { kind: "ewallet", label: "E-Wallet", icon: Smartphone },
    { kind: "savings", label: "Savings", icon: PiggyBank },
    { kind: "credit_card", label: "Credit Card", icon: CreditCard },
    { kind: "investment", label: "Investment", icon: TrendingUp },
  ];

function DraggableAccountRow({
  accName,
  accObj,
  kindMeta,
  editingAccount,
  setEditingAccount,
  editingAccountVal,
  setEditingAccountVal,
  editingAccountKind,
  setEditingAccountKind,
  commitEdit,
  accentColor,
  updateCreditCardDetails,
  triggerToast,
  poolReservesMap,
  accountBalancesById,
  dependentAccountKeys,
  toggleArchiveAccount,
  handleDeleteClick,
}: {
  accName: string;
  accObj?: Account;
  kindMeta: (typeof ACCOUNT_KINDS)[number];
  editingAccount: string | null;
  setEditingAccount: (name: string | null) => void;
  editingAccountVal: string;
  setEditingAccountVal: (val: string) => void;
  editingAccountKind: AccountKind;
  setEditingAccountKind: (kind: AccountKind) => void;
  commitEdit: (oldName: string, accObj?: Account) => Promise<void>;
  accentColor: string;
  updateCreditCardDetails?: (accountId: string, patch: Partial<CreditCardDetails>) => Promise<void>;
  triggerToast: (msg: string) => void;
  poolReservesMap: Map<string, { totalReservedCents: number }>;
  accountBalancesById: Record<string, number>;
  dependentAccountKeys: Set<string>;
  toggleArchiveAccount: (name: string) => void;
  handleDeleteClick: (targetAcc: Account) => void;
}) {
  const dragControls = useDragControls();
  const KindIcon = kindMeta.icon;

  return (
    <Reorder.Item
      value={accName}
      dragListener={false}
      dragControls={dragControls}
      className="flex justify-between items-center bg-card glass-surface shadow-sm py-2 px-2.5 rounded-xl border border-border/80 touch-pan-y"
    >
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <button
          type="button"
          aria-label={`Drag to reorder ${accName}`}
          onPointerDown={(e) => {
            e.preventDefault();
            NativeHaptics.lightTick();
            dragControls.start(e);
          }}
          style={{ touchAction: "none" }}
          className="w-9 h-9 -ml-1 flex items-center justify-center shrink-0 rounded-lg cursor-grab active:cursor-grabbing touch-none text-muted-foreground/60 hover:text-foreground hover:bg-muted/60 transition-colors"
        >
          <GripVertical className="w-4 h-4" aria-hidden="true" />
        </button>
        {editingAccount === accName ? (
          <div className="flex flex-col gap-2 flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                value={editingAccountVal}
                onChange={(e) => setEditingAccountVal(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void commitEdit(accName, accObj); }}
                aria-label={`Rename ${accName}`}
                className="flex-1 min-w-0 bg-muted px-2.5 py-1.5 rounded-lg text-sm font-semibold outline-none text-foreground border border-border"
              />
              <button
                type="button"
                onClick={() => void commitEdit(accName, accObj)}
                aria-label="Save account changes"
                style={{ backgroundColor: accentColor }}
                className="p-1.5 text-white rounded-lg shrink-0"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                aria-label="Cancel edit"
                className="p-1.5 bg-muted text-muted-foreground hover:text-foreground rounded-lg shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {accObj?.kind === "credit_card" ? (
              <div className="inline-flex items-center gap-1.5 self-start text-[10px] font-semibold px-2 py-1 rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Credit Card · Type locked</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                {ACCOUNT_KINDS.filter((k) =>
                  NON_CREDIT_CARD_ACCOUNT_KINDS.includes(k.kind)
                ).map((item) => {
                  const Icon = item.icon;
                  const isSelected = editingAccountKind === item.kind;
                  return (
                    <button
                      key={item.kind}
                      type="button"
                      onClick={() => setEditingAccountKind(item.kind)}
                      style={
                        isSelected
                          ? { backgroundColor: `${accentColor}1F`, borderColor: accentColor }
                          : {}
                      }
                      className={cn(
                        "flex items-center gap-1 py-1 px-2 text-[10px] font-bold rounded-md border transition-all",
                        isSelected
                          ? "border-primary text-foreground font-black"
                          : "bg-muted/40 border-border/60 text-muted-foreground hover:bg-muted"
                      )}
                    >
                      <Icon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-foreground truncate">{accName}</span>
              <span className="text-[9px] font-black text-muted-foreground/70 bg-muted px-1.5 py-0.5 rounded shrink-0">
                {accObj?.currencyCode || "RM"}
              </span>
            </div>
            {accObj?.kind === "credit_card" ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10px] text-muted-foreground">
                <span className="font-semibold inline-flex items-center gap-1 text-purple-600 dark:text-purple-400">
                  <CreditCard className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  {accObj.cardDetails?.issuer || kindMeta.label}
                  {accObj.cardDetails?.cardLastFour ? ` ···· ${accObj.cardDetails.cardLastFour}` : ""}
                </span>
                {accObj.creditLimit !== undefined && accObj.creditLimit !== null && (
                  <span className="font-mono tabular-nums">
                    · Limit {accObj.currencyCode || "RM"} {Number(accObj.creditLimit).toLocaleString()}
                  </span>
                )}
                <span className="font-mono tabular-nums">
                  · Stmt Day {accObj.statementDay || accObj.cardDetails?.statementDay || 15}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const currentDays = accObj.cardDetails?.reminderDaysBefore ?? 3;
                    const windows = [1, 3, 5, 7, 14];
                    const nextIdx = (windows.indexOf(currentDays) + 1) % windows.length;
                    const nextDays = windows[nextIdx];
                    if (updateCreditCardDetails) {
                      updateCreditCardDetails(accObj.id || accObj.name, {
                        reminderDaysBefore: nextDays,
                      });
                      triggerToast(`🔔 Alert: ${nextDays} days before due date for ${accObj.name}`);
                    }
                  }}
                  title="Click to cycle reminder window (1, 3, 5, 7, 14 days)"
                  className="font-mono text-primary bg-primary/10 hover:bg-primary/20 px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                >
                  Alert {accObj.cardDetails?.reminderDaysBefore ?? 3}d ↻
                </button>
                {accObj?.openingBalance !== undefined && Number(accObj.openingBalance) !== 0 && (
                  <span className="text-rose-500 font-mono tabular-nums font-medium">
                    · Debt {accObj.currencyCode || "RM"} {Math.abs(Number(accObj.openingBalance)).toFixed(2)}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 bg-muted/60 text-muted-foreground">
                  <KindIcon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  {kindMeta.label}
                </span>
                {accObj?.openingBalance !== undefined && Number(accObj.openingBalance) !== 0 && (
                  <span className="text-[10px] text-muted-foreground/70 font-mono">
                    Init: {Number(accObj.openingBalance) > 0 ? `+${accObj.openingBalance}` : accObj.openingBalance}
                  </span>
                )}
                {(() => {
                  const reserve = accObj?.id ? poolReservesMap.get(accObj.id) : undefined;
                  if (!reserve || reserve.totalReservedCents <= 0) return null;
                  const cur = accObj?.currencyCode || "RM";
                  const totalBal = accObj?.id ? (accountBalancesById[accObj.id] ?? 0) : 0;
                  const resAmt = reserve.totalReservedCents / 100;
                  const freeAmt = Math.round((totalBal - resAmt) * 100) / 100;
                  return (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-teal-500/10 text-teal-600 dark:text-teal-400">
                      Reserved: {cur} {resAmt.toFixed(2)} · Free: {cur} {freeAmt.toFixed(2)}
                    </span>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </div>

      {editingAccount !== accName && (
        <div className="flex items-center gap-1 shrink-0 ml-2">
          <button
            type="button"
            aria-label={`Edit ${accName}`}
            onClick={() => {
              setEditingAccount(accName);
              setEditingAccountVal(accName);
              setEditingAccountKind(accObj?.kind || "bank");
            }}
            className="text-muted-foreground hover:text-primary transition-colors p-1.5"
          >
            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Archive ${accName}`}
            title={
              accObj && ((accObj.id && dependentAccountKeys.has(accObj.id)) || dependentAccountKeys.has(accObj.name.trim().toLowerCase()))
                ? `Archive ${accName} (Preserves financial history)`
                : `Archive ${accName}`
            }
            onClick={() => { toggleArchiveAccount(accName); triggerToast(`"${accName}" archived`); }}
            className="text-muted-foreground hover:text-amber-500 transition-colors p-1.5"
          >
            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Delete ${accName}`}
            title={`Delete ${accName}`}
            onClick={() => {
              const target = accObj || { name: accName, currencyCode: "RM", isArchived: false };
              handleDeleteClick(target);
            }}
            className="text-muted-foreground hover:text-red-500 transition-colors p-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </Reorder.Item>
  );
}

/**
 * Drag-to-reorder, rename-in-place, archive, and delete account manager.
 * Supports selecting account kind (bank, cash, ewallet, savings, credit_card, investment),
 * optional opening balances, credit card parameters, and per-currency picker.
 */
export function ManageAccountsModal({
  accounts,
  accountObjects,
  reorderAccounts,
  renameAccount: _renameAccount,
  toggleArchiveAccount,
  deleteAccount,
  addAccount,
  addCreditCardAccount,
  updateAccount,
  updateCreditCardDetails,
  confirmAction: _confirmAction,
  triggerToast,
  accentColor,
  onClose,
}: {
  accounts: string[];
  accountObjects: Account[];
  reorderAccounts: (next: string[]) => Promise<void>;
  renameAccount: (oldName: string, next: string) => void;
  toggleArchiveAccount: (name: string) => void;
  deleteAccount: (name: string) => Promise<{ success: boolean; error?: string }> | void;
  addAccount: (name: string, currency?: string, kind?: AccountKind, openingBalance?: number) => void;
  addCreditCardAccount?: (params: {
    name: string;
    currencyCode?: string;
    creditLimit?: number | null;
    openingBalance?: number;
    issuer?: string;
    cardLastFour?: string;
    statementDay: number;
    gracePeriodDays?: number;
    dueDay?: number | null;
    apr?: number | null;
    cardColor?: string | null;
    reminderDaysBefore?: number;
  }) => Promise<void>;
  updateAccount?: (nameOrId: string, patch: Partial<Account>) => Promise<{ success: boolean; error?: string }> | void;
  updateCreditCardDetails?: (accountId: string, patch: Partial<CreditCardDetails>) => Promise<void>;
  confirmAction: (title: string, message: string, onConfirm: () => void) => void;
  triggerToast: (msg: string) => void;
  accentColor: string;
  onClose: () => void;
}) {
  const [editingAccount, setEditingAccount] = useState<string | null>(null);
  const [editingAccountVal, setEditingAccountVal] = useState("");
  const [editingAccountKind, setEditingAccountKind] = useState<AccountKind>("bank");

  // Context financial dependencies for safe deletion validation (Stage C)
  const { transactions, subscriptions, fixedBills, utilities } = useLedger();
  const { statements, creditCardPayments, cashbackRecords } = useCreditCards();
  const { sharedPools } = useSharedPoolsContext();
  const { updateAccount: contextUpdateAccount } = useAccounts();

  useBackButtonDismiss(true, onClose);

  const resolvedUpdateAccount = updateAccount || contextUpdateAccount;

  const poolReservesMap = useMemo(
    () => computeAccountPoolReserves(sharedPools),
    [sharedPools]
  );

  const accountBalancesById = useMemo(
    () => calculateAccountBalances(accountObjects, transactions).balancesById,
    [accountObjects, transactions]
  );

  // Single O(T) pass to track which account IDs/names have linked records
  // (replaces O(Accounts × Transactions) scan inside accounts.map on every keystroke)
  const dependentAccountKeys = useMemo(() => {
    const keys = new Set<string>();
    const addKey = (val?: string | null) => {
      if (!val) return;
      keys.add(val);
      keys.add(val.trim().toLowerCase());
    };
    for (const t of transactions) {
      addKey(t.account_id);
      addKey(t.account);
      addKey(t.to_account_id);
      addKey(t.to_account);
    }
    for (const s of statements) addKey(s.accountId);
    for (const p of creditCardPayments) {
      addKey(p.accountId);
      addKey(p.sourceAccountId);
    }
    for (const sub of [...subscriptions, ...fixedBills, ...utilities]) {
      addKey(sub.source_account_id);
      addKey(sub.sourceAccount);
    }
    for (const cb of cashbackRecords) {
      addKey(cb.cardId);
      addKey(cb.cardName);
      addKey(cb.destinationAccountId);
      addKey(cb.destinationAccountName);
    }
    for (const pool of sharedPools) {
      addKey(pool.holdingAccountId);
      addKey(pool.billingAccountId);
    }
    return keys;
  }, [transactions, statements, creditCardPayments, subscriptions, fixedBills, utilities, cashbackRecords, sharedPools]);

  // Deletion protection state
  const [blockedDep, setBlockedDep] = useState<{
    account: Account;
    dep: AccountDependencyResult;
  } | null>(null);
  const [emptyDeleteTarget, setEmptyDeleteTarget] = useState<Account | null>(null);
  const [isDeletingEmpty, setIsDeletingEmpty] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (blockedDep) setBlockedDep(null);
        else if (emptyDeleteTarget) setEmptyDeleteTarget(null);
        else if (editingAccount) setEditingAccount(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [blockedDep, emptyDeleteTarget, editingAccount, onClose]);

  const archived = accountObjects.filter((a) => a.isArchived);

  // Safe deletion gatekeeper
  const handleDeleteClick = (targetAcc: Account) => {
    const dep = checkAccountDependencies(targetAcc, {
      transactions,
      statements,
      creditCardPayments,
      subscriptions,
      fixedBills,
      utilities,
      cashbackRecords,
      sharedPools,
    });

    if (dep.hasDependencies) {
      NativeHaptics.errorShake();
      setBlockedDep({ account: targetAcc, dep });
    } else {
      NativeHaptics.lightTick();
      setEmptyDeleteTarget(targetAcc);
    }
  };

  const handleExecuteEmptyDelete = async () => {
    if (!emptyDeleteTarget) return;
    setIsDeletingEmpty(true);
    try {
      const res = await deleteAccount(emptyDeleteTarget.name);
      if (res && !res.success) {
        NativeHaptics.errorShake();
        triggerToast(res.error || "Failed to delete account");
      } else {
        NativeHaptics.successMedium();
        triggerToast(`"${emptyDeleteTarget.name}" deleted.`);
      }
    } finally {
      setIsDeletingEmpty(false);
      setEmptyDeleteTarget(null);
    }
  };

  const commitEdit = async (oldName: string, accObj?: Account) => {
    const next = editingAccountVal.trim();
    if (!next) {
      NativeHaptics.errorShake();
      triggerToast("⚠️ Account name cannot be empty.");
      return;
    }

    const nameChanged = next.toLowerCase() !== oldName.trim().toLowerCase() || next !== oldName;
    const isDuplicate = accountObjects.some(
      (a) => a.name.trim().toLowerCase() === next.toLowerCase() && a.name !== oldName
    );
    if (isDuplicate) {
      NativeHaptics.errorShake();
      triggerToast(`⚠️ An account named "${next}" already exists.`);
      return;
    }

    const currentKind: AccountKind = accObj?.kind || "bank";
    const isCreditCard = currentKind === "credit_card";
    const kindChanged = !isCreditCard && editingAccountKind !== currentKind;

    if (!nameChanged && !kindChanged) {
      setEditingAccount(null);
      return;
    }

    if (
      kindChanged &&
      editingAccountKind === "investment" &&
      accObj?.id &&
      sharedPools.some((p) => p.holdingAccountId === accObj.id && p.status !== "completed")
    ) {
      NativeHaptics.errorShake();
      triggerToast("Cannot switch an active Shared Pool holding account to Investment — keep it as a liquid account.");
      return;
    }

    const targetKey = accObj?.id || oldName;
    const patch: Partial<Account> = {
      name: next,
      ...(!isCreditCard ? { kind: editingAccountKind } : {}),
    };

    const res = await resolvedUpdateAccount(targetKey, patch);
    if (res && !res.success) {
      NativeHaptics.errorShake();
      triggerToast(`⚠️ ${res.error || "Failed to update account."}`);
      return;
    }

    NativeHaptics.successMedium();
    setEditingAccount(null);
    if (nameChanged && kindChanged) {
      triggerToast("Account updated!");
    } else if (kindChanged) {
      triggerToast("Account type updated!");
    } else {
      triggerToast("Account renamed!");
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 md:p-6">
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
        aria-labelledby="accounts-title"
        className="bg-card glass-modal w-[calc(100%-24px)] max-w-md md:w-full md:max-w-lg mx-auto rounded-3xl border border-border/50 shadow-heavy z-10 overflow-hidden flex flex-col max-h-[85dvh] will-change-transform"
      >
        <div className="px-4 py-3.5 border-b border-border/40 flex justify-between items-center bg-muted/20">
          <h3 id="accounts-title" className="font-bold text-foreground">Manage Accounts</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 hover:bg-muted rounded-full transition-colors"
          >
            <X className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>

        <p className="px-4 pt-2.5 text-[10px] font-bold text-muted-foreground uppercase tracking-wider text-center">
          Drag grip handle to reorder
        </p>

        <div className="flex-1 overflow-y-auto px-3.5 py-2.5 hide-scrollbar space-y-1.5 touch-pan-y">
          <Reorder.Group axis="y" values={accounts} onReorder={reorderAccounts} className="space-y-1.5">
            {accounts.map((accName) => {
              const accObj = accountObjects.find(
                (a) => a.name.trim().toLowerCase() === accName.trim().toLowerCase()
              );
              const kindMeta =
                ACCOUNT_KINDS.find((k) => k.kind === (accObj?.kind || "bank")) || ACCOUNT_KINDS[0];

              return (
                <DraggableAccountRow
                  key={accName}
                  accName={accName}
                  accObj={accObj}
                  kindMeta={kindMeta}
                  editingAccount={editingAccount}
                  setEditingAccount={setEditingAccount}
                  editingAccountVal={editingAccountVal}
                  setEditingAccountVal={setEditingAccountVal}
                  editingAccountKind={editingAccountKind}
                  setEditingAccountKind={setEditingAccountKind}
                  commitEdit={commitEdit}
                  accentColor={accentColor}
                  updateCreditCardDetails={updateCreditCardDetails}
                  triggerToast={triggerToast}
                  poolReservesMap={poolReservesMap}
                  accountBalancesById={accountBalancesById}
                  dependentAccountKeys={dependentAccountKeys}
                  toggleArchiveAccount={toggleArchiveAccount}
                  handleDeleteClick={handleDeleteClick}
                />
              );
            })}
          </Reorder.Group>

          {archived.length > 0 && (
            <div className="mt-4 pt-4 border-t border-border/40">
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2 px-1">
                Archived
              </p>
              <div className="space-y-2">
                {archived.map((acc) => {
                  const kindMeta =
                    ACCOUNT_KINDS.find((k) => k.kind === (acc.kind || "bank")) || ACCOUNT_KINDS[0];
                  const KindIcon = kindMeta.icon;

                  return (
                    <div
                      key={acc.name}
                      className="flex justify-between items-center bg-muted/30 p-3 rounded-xl border border-border/50 opacity-60"
                    >
                      <div className="flex flex-col flex-1 min-w-0 mr-2">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm text-muted-foreground truncate">{acc.name}</span>
                          <span className="text-[9px] font-black text-muted-foreground/60 bg-muted px-1.5 py-0.5 rounded">
                            {acc.currencyCode || "RM"}
                          </span>
                        </div>
                        {acc.kind === "credit_card" ? (
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 bg-purple-500/10 text-purple-600 dark:text-purple-400">
                              <CreditCard className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              {acc.cardDetails?.issuer || kindMeta.label}
                              {acc.cardDetails?.cardLastFour ? ` •••• ${acc.cardDetails.cardLastFour}` : ""}
                            </span>
                            {acc.creditLimit !== undefined && acc.creditLimit !== null && (
                              <span className="text-[10px] font-mono text-muted-foreground/60">
                                Limit: {acc.currencyCode || "RM"} {Number(acc.creditLimit).toLocaleString()}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 bg-muted/60 text-muted-foreground">
                              <KindIcon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              {kindMeta.label}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => { toggleArchiveAccount(acc.name); triggerToast(`"${acc.name}" restored`); }}
                          className="text-xs font-bold px-3 py-1 rounded-lg bg-muted text-muted-foreground hover:text-foreground transition-colors"
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${acc.name}`}
                          title={`Delete ${acc.name}`}
                          onClick={() => handleDeleteClick(acc)}
                          className="p-1.5 text-muted-foreground hover:text-red-500 transition-colors rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {accountObjects.length === 0 && (
            <p className="text-center text-sm font-medium text-muted-foreground py-4">
              No accounts defined!
            </p>
          )}
        </div>

        {/* Add Account Section */}
        <AddAccountSection
          accountObjects={accountObjects}
          addAccount={addAccount}
          addCreditCardAccount={addCreditCardAccount}
          triggerToast={triggerToast}
          accentColor={accentColor}
        />
      </motion.div>

      <AccountDeleteGuardModals
        blockedDep={blockedDep}
        onCloseBlocked={() => setBlockedDep(null)}
        onArchiveBlocked={(accountName) => {
          toggleArchiveAccount(accountName);
          triggerToast(`"${accountName}" archived`);
          setBlockedDep(null);
        }}
        emptyDeleteTarget={emptyDeleteTarget}
        isDeletingEmpty={isDeletingEmpty}
        onCloseEmpty={() => setEmptyDeleteTarget(null)}
        onConfirmEmptyDelete={handleExecuteEmptyDelete}
      />
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : null;
}
