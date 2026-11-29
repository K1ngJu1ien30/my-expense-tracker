"use client";

import { useState, useMemo, useEffect } from "react";
import { motion, Reorder, AnimatePresence } from "framer-motion";
import {
  X,
  GripVertical,
  Edit2,
  Check,
  Archive,
  Trash2,
  Plus,
  Landmark,
  Wallet,
  Smartphone,
  PiggyBank,
  CreditCard,
  TrendingUp,
  ShieldAlert,
  Lock,
} from "lucide-react";
import type { Account, AccountKind, CreditCardDetails } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NativeHaptics } from "@/lib/haptics";
import { useAppData } from "@/lib/context";
import { NON_CREDIT_CARD_ACCOUNT_KINDS } from "@/lib/hooks/useAccountsState";
import {
  checkAccountDependencies,
  AccountDependencyResult,
} from "@/lib/accountIntegrity";
import { calculateAccountBalances } from "@/lib/balance";
import { computeAccountPoolReserves } from "@/lib/sharedPools";

const CURRENCIES = ["RM", "SGD", "USD", "JPY"] as const;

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
  const [newAccount, setNewAccount] = useState("");
  const [newAccountCurrency, setNewAccountCurrency] = useState<string>("RM");
  const [newAccountKind, setNewAccountKind] = useState<AccountKind>("bank");
  const [newAccountOpeningBalance, setNewAccountOpeningBalance] = useState("");
  const [editingAccount, setEditingAccount] = useState<string | null>(null);
  const [editingAccountVal, setEditingAccountVal] = useState("");
  const [editingAccountKind, setEditingAccountKind] = useState<AccountKind>("bank");
  const [nameError, setNameError] = useState<string | null>(null);

  // Credit card specific fields
  const [issuer, setIssuer] = useState("");
  const [cardLastFour, setCardLastFour] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [statementDay, setStatementDay] = useState("15");
  const [gracePeriodDays, setGracePeriodDays] = useState("20");
  const [apr, setApr] = useState("");
  const [reminderDaysBefore, setReminderDaysBefore] = useState("3");

  // Context financial dependencies for safe deletion validation (Stage C)
  const {
    transactions,
    statements,
    creditCardPayments,
    subscriptions,
    fixedBills,
    utilities,
    cashbackRecords,
    sharedPools,
    updateAccount: contextUpdateAccount,
  } = useAppData();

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
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);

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

  const submitNew = async () => {
    if (isSubmittingNew) return;
    setNameError(null);
    const name = newAccount.trim();
    if (!name) {
      setNameError("Account name cannot be empty.");
      NativeHaptics.errorShake();
      triggerToast("⚠️ Account name cannot be empty.");
      return;
    }
    const isDuplicate = accountObjects.some(
      (a) => a.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (isDuplicate) {
      setNameError(`An account named "${name}" already exists.`);
      NativeHaptics.errorShake();
      triggerToast(`⚠️ An account named "${name}" already exists.`);
      return;
    }

    const parsedBal = newAccountOpeningBalance.trim() ? parseFloat(newAccountOpeningBalance) : 0;
    const openingBalance = isNaN(parsedBal) ? 0 : parsedBal;

    setIsSubmittingNew(true);
    try {
      if (newAccountKind === "credit_card" && addCreditCardAccount) {
        const sDay = parseInt(statementDay, 10);
        const validStatementDay = isNaN(sDay) || sDay < 1 ? 15 : Math.min(sDay, 31);
        const parsedGrace = parseInt(gracePeriodDays, 10);
        const validGrace = isNaN(parsedGrace) || parsedGrace < 0 ? 20 : parsedGrace;
        const parsedLimit = creditLimit.trim() ? parseFloat(creditLimit) : null;
        const validLimit = parsedLimit !== null && !isNaN(parsedLimit) && parsedLimit >= 0 ? parsedLimit : null;
        const parsedApr = apr.trim() ? parseFloat(apr) : null;
        const validApr = parsedApr !== null && !isNaN(parsedApr) && parsedApr >= 0 ? parsedApr : null;
        const parsedRemind = parseInt(reminderDaysBefore, 10);
        const validRemind = isNaN(parsedRemind) || parsedRemind < 0 ? 3 : parsedRemind;
        const cleanLastFour = cardLastFour.trim().slice(-4);

        await addCreditCardAccount({
          name,
          currencyCode: newAccountCurrency,
          openingBalance,
          creditLimit: validLimit,
          statementDay: validStatementDay,
          gracePeriodDays: validGrace,
          apr: validApr,
          issuer: issuer.trim() || undefined,
          cardLastFour: cleanLastFour || undefined,
          reminderDaysBefore: validRemind,
        });

        NativeHaptics.successMedium();
        triggerToast(`Credit card "${name}" added!`);
        setNewAccount("");
        setNewAccountCurrency("RM");
        setNewAccountKind("bank");
        setNewAccountOpeningBalance("");
        setIssuer("");
        setCardLastFour("");
        setCreditLimit("");
        setStatementDay("15");
        setGracePeriodDays("20");
        setApr("");
        setReminderDaysBefore("3");
        return;
      }

      addAccount(name, newAccountCurrency, newAccountKind, openingBalance);
      NativeHaptics.successMedium();
      triggerToast(`"${name}" added!`);
      setNewAccount("");
      setNewAccountCurrency("RM");
      setNewAccountKind("bank");
      setNewAccountOpeningBalance("");
    } finally {
      setIsSubmittingNew(false);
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

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
      />
      <motion.div
        initial={{ y: 20, opacity: 0, scale: 0.95 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 20, opacity: 0, scale: 0.95 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="accounts-title"
        className="bg-card w-full max-w-sm sm:max-w-md rounded-[2rem] shadow-heavy z-10 overflow-hidden flex flex-col max-h-[88dvh]"
      >
        <div className="p-5 border-b border-border/40 flex justify-between items-center bg-muted/20">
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

        <p className="px-5 pt-3 text-[10px] font-bold text-muted-foreground uppercase tracking-wider text-center">
          Drag to reorder
        </p>

        <div className="flex-1 overflow-y-auto p-4 hide-scrollbar space-y-2">
          <Reorder.Group axis="y" values={accounts} onReorder={reorderAccounts} className="space-y-2">
            {accounts.map((accName) => {
              const accObj = accountObjects.find(
                (a) => a.name.trim().toLowerCase() === accName.trim().toLowerCase()
              );
              const kindMeta =
                ACCOUNT_KINDS.find((k) => k.kind === (accObj?.kind || "bank")) || ACCOUNT_KINDS[0];
              const KindIcon = kindMeta.icon;

              return (
                <Reorder.Item
                  key={accName}
                  value={accName}
                  className="flex justify-between items-center bg-card shadow-sm p-3 rounded-xl border border-border/80 cursor-grab active:cursor-grabbing"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <GripVertical className="w-4 h-4 text-muted-foreground/50 shrink-0" aria-hidden="true" />
                    {editingAccount === accName ? (
                      <div
                        className="flex flex-col gap-2 flex-1 min-w-0"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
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
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                              <CreditCard className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              {accObj.cardDetails?.issuer || kindMeta.label}
                              {accObj.cardDetails?.cardLastFour ? ` •••• ${accObj.cardDetails.cardLastFour}` : ""}
                            </span>
                            {accObj.creditLimit !== undefined && accObj.creditLimit !== null && (
                              <span className="text-[10px] font-mono text-muted-foreground/80 bg-muted/70 px-1.5 py-0.5 rounded">
                                Limit: {accObj.currencyCode || "RM"} {Number(accObj.creditLimit).toLocaleString()}
                              </span>
                            )}
                            <span className="text-[10px] font-mono text-muted-foreground/80 bg-muted/70 px-1.5 py-0.5 rounded">
                              Stmt: Day {accObj.statementDay || accObj.cardDetails?.statementDay || 15}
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
                              className="text-[10px] font-mono text-primary bg-primary/10 hover:bg-primary/20 px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                            >
                              🔔 Alert: {accObj.cardDetails?.reminderDaysBefore ?? 3}d ↻
                            </button>
                            {accObj?.openingBalance !== undefined && Number(accObj.openingBalance) !== 0 && (
                              <span className="text-[10px] text-rose-500 font-mono font-medium">
                                Debt: {accObj.currencyCode || "RM"} {Math.abs(Number(accObj.openingBalance)).toFixed(2)}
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
        <div className="p-4 border-t border-border/40 bg-muted/20 space-y-2.5 shrink-0">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-1">
            Add New Account
          </p>

          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                value={newAccount}
                onChange={(e) => {
                  setNewAccount(e.target.value);
                  if (nameError) setNameError(null);
                }}
                type="text"
                placeholder={newAccountKind === "credit_card" ? "Card nickname (e.g. Maybank 2 Gold)" : "Account name (e.g. Maybank)"}
                aria-label="New account name"
                aria-invalid={!!nameError}
                className={cn(
                  "flex-1 bg-card rounded-xl px-3.5 py-2 text-sm font-medium outline-none border transition-colors text-foreground placeholder:text-muted-foreground/60",
                  nameError
                    ? "border-rose-500/80 ring-2 ring-rose-500/20 text-rose-500"
                    : "border-border"
                )}
                onKeyDown={(e) => { if (e.key === "Enter") submitNew(); }}
              />
              <input
                value={newAccountOpeningBalance}
                onChange={(e) => setNewAccountOpeningBalance(e.target.value)}
                type="number"
                step="any"
                placeholder={newAccountKind === "credit_card" ? "Current debt (0.00)" : "Initial balance (0.00)"}
                aria-label={newAccountKind === "credit_card" ? "Current debt" : "Opening balance"}
                className="w-36 bg-card rounded-xl px-3 py-2 text-sm font-medium outline-none border border-border text-foreground placeholder:text-muted-foreground/60"
                onKeyDown={(e) => { if (e.key === "Enter") submitNew(); }}
              />
            </div>
            {nameError && (
              <p role="alert" className="text-xs font-bold text-rose-500 px-1 animate-in fade-in slide-in-from-top-1 duration-200">
                {nameError}
              </p>
            )}

            {/* Account Kind Selection */}
            <div className="grid grid-cols-3 gap-1.5">
              {ACCOUNT_KINDS.map((item) => {
                const Icon = item.icon;
                const isSelected = newAccountKind === item.kind;
                return (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => setNewAccountKind(item.kind)}
                    style={isSelected ? { backgroundColor: `${accentColor}1F`, borderColor: accentColor } : {}}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[10px] font-bold rounded-lg border transition-all ${isSelected
                        ? "border-primary text-foreground shadow-xs font-black"
                        : "bg-card border-border/60 text-muted-foreground hover:bg-muted"
                      }`}
                  >
                    <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Credit Card Specific Configuration Accordion/Panel */}
            {newAccountKind === "credit_card" && (
              <div className="p-3 bg-card rounded-xl border border-border/80 space-y-2 text-xs shadow-xs animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="flex items-center gap-1.5 text-foreground">
                    <CreditCard className="w-3.5 h-3.5 text-purple-500" aria-hidden="true" />
                    Card Settings
                  </span>
                  <span className="text-[10px] text-rose-500 font-semibold bg-rose-500/10 px-1.5 py-0.5 rounded">
                    Liability
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      Bank / Issuer
                    </label>
                    <input
                      value={issuer}
                      onChange={(e) => setIssuer(e.target.value)}
                      type="text"
                      placeholder="e.g. Maybank / CIMB"
                      aria-label="Card issuer"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none border border-border text-foreground placeholder:text-muted-foreground/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      Last 4 Digits
                    </label>
                    <input
                      value={cardLastFour}
                      onChange={(e) => setCardLastFour(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      type="text"
                      maxLength={4}
                      placeholder="e.g. 8821"
                      aria-label="Last 4 digits"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-mono font-medium outline-none border border-border text-foreground placeholder:text-muted-foreground/50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      Credit Limit
                    </label>
                    <input
                      value={creditLimit}
                      onChange={(e) => setCreditLimit(e.target.value)}
                      type="number"
                      min="0"
                      step="any"
                      placeholder="e.g. 10000"
                      aria-label="Credit limit"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none border border-border text-foreground placeholder:text-muted-foreground/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      Stmt Day
                    </label>
                    <input
                      value={statementDay}
                      onChange={(e) => setStatementDay(e.target.value)}
                      type="number"
                      min="1"
                      max="31"
                      placeholder="15"
                      aria-label="Statement closing day"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none border border-border text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      Grace (Days)
                    </label>
                    <input
                      value={gracePeriodDays}
                      onChange={(e) => setGracePeriodDays(e.target.value)}
                      type="number"
                      min="0"
                      max="60"
                      placeholder="20"
                      aria-label="Grace period in days"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none border border-border text-foreground"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      APR % (Optional)
                    </label>
                    <input
                      value={apr}
                      onChange={(e) => setApr(e.target.value)}
                      type="number"
                      step="any"
                      placeholder="e.g. 15.0"
                      aria-label="Annual percentage rate"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none border border-border text-foreground placeholder:text-muted-foreground/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                      Reminder (Days)
                    </label>
                    <input
                      value={reminderDaysBefore}
                      onChange={(e) => setReminderDaysBefore(e.target.value)}
                      type="number"
                      min="0"
                      max="30"
                      placeholder="3"
                      aria-label="Payment reminder days before"
                      className="w-full bg-muted/50 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none border border-border text-foreground"
                    />
                    <div className="flex gap-1 mt-1">
                      {[1, 3, 5, 7, 14].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setReminderDaysBefore(String(d))}
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border transition-colors ${reminderDaysBefore === String(d)
                              ? "bg-primary text-white border-primary"
                              : "bg-muted/50 text-muted-foreground border-border/50 hover:bg-muted"
                            }`}
                        >
                          {d}d
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <p className="text-[10px] text-muted-foreground/80 leading-tight pt-0.5">
                  💡 Outstanding balance is treated as starting unpaid debt and reflected as a liability in your net worth.
                </p>
              </div>
            )}

            {/* Currency Selection + Submit Button */}
            <div className="flex items-center gap-2 pt-0.5">
              <div className="flex gap-1.5 flex-1">
                {CURRENCIES.map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setNewAccountCurrency(cur)}
                    style={newAccountCurrency === cur ? { backgroundColor: accentColor, color: "#fff" } : {}}
                    className={`flex-1 py-1.5 text-[10px] font-black tracking-wider rounded-lg transition-all ${newAccountCurrency === cur
                        ? "shadow-sm scale-[1.03]"
                        : "bg-card text-muted-foreground hover:bg-border border border-border/40"
                      }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Add account"
                style={{ backgroundColor: accentColor }}
                onClick={submitNew}
                className="text-white px-3.5 py-1.5 rounded-xl hover:scale-[1.02] active:scale-95 transition-transform flex items-center gap-1 text-xs font-bold shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      {/* ─── Blocked Deletion Alert Modal (Stage C) ────────────────────────── */}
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
                    onClick={() => {
                      toggleArchiveAccount(blockedDep.account.name);
                      triggerToast(`"${blockedDep.account.name}" archived`);
                      setBlockedDep(null);
                    }}
                    className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive &quot;{blockedDep.account.name}&quot; (Recommended)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBlockedDep(null)}
                  className="w-full py-2 px-4 bg-muted hover:bg-border/60 text-muted-foreground hover:text-foreground rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Keep Account
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── Empty Account Deletion Confirmation Modal (Stage C) ──────────── */}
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
                  onClick={() => setEmptyDeleteTarget(null)}
                  className="flex-1 py-2.5 bg-muted hover:bg-border/60 text-muted-foreground hover:text-foreground rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingEmpty}
                  onClick={handleExecuteEmptyDelete}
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
    </div>
  );
}
