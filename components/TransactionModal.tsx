"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence, PanInfo, useDragControls } from "framer-motion";
import { X, ArrowRight, Sparkles, ChevronDown, Lock, CreditCard, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { cn, formatLocalDate, getLocalDateKeyFromIso, parseLocalDateToIso, roundCurrency } from "@/lib/utils";
import { convertCurrencySafe } from "@/lib/balance";

import { useAccounts, useAuthPrefs, useLedger, useUIActions } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import { getCachedModel, loadModel, predict, type Prediction, type PredictorModel } from "@/lib/categoryPredictor";
import { AUTO_EXCLUDE_CATEGORIES } from "@/lib/velocity";
import CustomDatePicker from "@/components/CustomDatePicker";
import type { CreditCardTxType, Account } from "@/lib/types";
import { SegmentedControl, type TxType } from "@/components/transaction/SegmentedControl";
import { AdaptiveFastSelect } from "@/components/transaction/AdaptiveFastSelect";
import { CreditCardContextBanner } from "@/components/transaction/CreditCardContextBanner";
import { TransactionOptionsRow } from "@/components/transaction/TransactionOptionsRow";
import { rankAccountsByUsage, rankCategoriesByUsage } from "@/lib/smartSelector";

export default function TransactionModal({
  isOpen,
  onClose,
  editTransactionId = null,
}: {
  isOpen: boolean;
  onClose: () => void;
  editTransactionId?: string | null;
}) {
  const {
    accentColor,
    currency,
    exchangeRates,
    triggerDerry,
    session,
    pinnedAccounts,
    togglePinAccount,
    pinnedCategories,
    togglePinCategory,
  } = useAuthPrefs();
  const { categories, accounts, accountObjects } = useAccounts();
  const { addTransaction, updateTransaction, transactions } = useLedger();
  const { triggerToast, setEditTransactionId, openCreditCardPayment } = useUIActions();
  const dragControls = useDragControls();

  const [txType, setTxType] = useState<TxType>("Expense");
  const [modalCurrency, setModalCurrency] = useState(currency);
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);
  const [account, setAccount] = useState("");
  const [toAccount, setToAccount] = useState("");
  const [category, setCategory] = useState(categories[0] || "Food");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => formatLocalDate());
  const [status, setStatus] = useState<"cleared" | "pending">("cleared");
  const [isClaimable, setIsClaimable] = useState(false);
  // Per-transaction override for Spending Velocity.
  //   • null  → defer to the category auto-rule
  //   • true  → explicitly excluded from velocity
  //   • false → explicitly included (overrides the auto-rule)
  const [excludeFromVelocity, setExcludeFromVelocity] = useState<boolean | null>(null);
  // "More options" disclosure — hides the velocity-override control behind
  // a single tap since the category auto-rule handles the ~90% case.
  // Collapsed by default; expands only when the user wants to override.
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [creditCardTxType, setCreditCardTxType] = useState<CreditCardTxType>("purchase");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);

  // Pre-indexed account lookup maps so keystrokes never linearly scan accountObjects
  const { accountLookup, creditCardKeys } = useMemo(() => {
    const byKey = new Map<string, Account>();
    const ccKeys = new Set<string>();
    for (const a of accountObjects) {
      const lower = a.name.trim().toLowerCase();
      byKey.set(lower, a);
      if (a.id) byKey.set(a.id, a);
      if (a.kind === "credit_card") {
        ccKeys.add(lower);
        if (a.id) ccKeys.add(a.id.toLowerCase());
      }
    }
    return { accountLookup: byKey, creditCardKeys: ccKeys };
  }, [accountObjects]);

  const selectedAcc =
    accountLookup.get(account) || accountLookup.get(account.trim().toLowerCase());
  const selectedToAcc =
    accountLookup.get(toAccount) || accountLookup.get(toAccount.trim().toLowerCase());
  const isCreditCardSource = selectedAcc?.kind === "credit_card";
  const isCreditCardDest = selectedToAcc?.kind === "credit_card";

  // Imperative ref for the amount <input>, kept for future use if we ever
  // want to programmatically focus it. NOT auto-focused on open — see the
  // rationale below.
  //
  // UX decision: the modal does NOT auto-focus any field on open.
  //   - `autoFocus` is unreliable because AppLayout keeps the modal
  //     mounted across opens, so it only fires the first time.
  //   - Programmatic focus-on-open is worse: on Android WebView the
  //     keyboard then animates up immediately and covers the form,
  //     and (critically) whichever field Android decides to restore
  //     focus to — amount, note, or nothing — is non-deterministic.
  //     Users reported the keyboard popping up on the wrong field
  //     (note instead of amount) intermittently.
  //   - Doing nothing on open is both simpler and what the user
  //     actually wants: the modal just appears, they tap what they
  //     want to edit. No phantom keyboards.
  const amountInputRef = useRef<HTMLInputElement>(null);

  // ─── Category auto-suggest state ───────────────────────────────────────
  // Loaded once when the modal opens; refreshed on close so learnings from
  // the previous save appear on the next open.
  const [predictorModel, setPredictorModel] = useState<PredictorModel | null>(null);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  // Dismissed suggestions shouldn't re-appear for the same note in this session.
  const [dismissedForNote, setDismissedForNote] = useState<string>("");
  // Track whether the user manually picked a category so we don't overwrite
  // their choice with a later prediction.
  const [userPickedCategory, setUserPickedCategory] = useState(false);

  const isActuallyOpen = isOpen || editTransactionId !== null;

  // Refs for reading the latest defaults inside one-shot open/edit effects
  // without adding volatile collections to effect dependency arrays.
  const accountsRef = useRef(accounts);
  const accountObjectsRef = useRef(accountObjects);
  const categoriesRef = useRef(categories);
  const currencyRef = useRef(currency);
  useEffect(() => { accountsRef.current = accounts; }, [accounts]);
  useEffect(() => { accountObjectsRef.current = accountObjects; }, [accountObjects]);
  useEffect(() => { categoriesRef.current = categories; }, [categories]);
  useEffect(() => { currencyRef.current = currency; }, [currency]);

  // Lifecycle & draft-protection refs:
  //   • wasOpenRef: detects closed → open transitions so add-mode resets
  //     happen ONLY when the modal opens fresh, never on background updates.
  //   • initializedEditIdRef: tracks which editTransactionId has already been
  //     loaded into the form so background `transactions` refreshes cannot
  //     overwrite in-progress edits.
  //   • hasUserDraftRef: set as soon as the user types into amount or note,
  //     guaranteeing background state hydration never erases user input.
  const wasOpenRef = useRef(false);
  const initializedEditIdRef = useRef<string | null>(null);
  const hasUserDraftRef = useRef(false);
  const userPickedAccountRef = useRef(false);
  const userPickedToAccountRef = useRef(false);

  // Resolve ONLY the specific transaction being edited (always null in add
  // mode so changes to `transactions` never even trigger the edit effect).
  const editTransaction = useMemo(
    () => (editTransactionId ? transactions.find(t => t.id === editTransactionId) ?? null : null),
    [editTransactionId, transactions]
  );
  const isPoolLocked = Boolean(editTransaction?.pool_id);

  const rankedAccounts = useMemo(
    () => rankAccountsByUsage(accounts, transactions, pinnedAccounts),
    [accounts, transactions, pinnedAccounts]
  );

  const rankedCategories = useMemo(
    () =>
      rankCategoriesByUsage(
        categories,
        transactions,
        pinnedCategories,
        txType.toLowerCase() as "expense" | "income" | "transfer"
      ),
    [categories, transactions, pinnedCategories, txType]
  );

  const rankedAccountsRef = useRef(rankedAccounts);
  const rankedCategoriesRef = useRef(rankedCategories);
  useEffect(() => { rankedAccountsRef.current = rankedAccounts; }, [rankedAccounts]);
  useEffect(() => { rankedCategoriesRef.current = rankedCategories; }, [rankedCategories]);

  // Seed default account/toAccount/category ONLY when currently empty or
  // still holding a stale placeholder default before user selection (e.g.
  // real accounts arriving right after cold start). Never touches amount,
  // note, or any user-selected field.
  useEffect(() => {
    if (accounts.length === 0) return;
    const topAccount = rankedAccounts[0] || accounts[0];
    const secondAccount = rankedAccounts[1] || rankedAccounts[0] || accounts[1] || accounts[0];
    if (!editTransactionId && (!account || (!userPickedAccountRef.current && !accounts.includes(account)))) {
      setAccount(topAccount);
    }
    if (!editTransactionId && (!toAccount || (!userPickedToAccountRef.current && !accounts.includes(toAccount)))) {
      setToAccount(secondAccount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, rankedAccounts]);

  useEffect(() => {
    if (categories.length === 0) return;
    const topCategory = rankedCategories[0] || categories[0];
    if (!editTransactionId && (!category || (!userPickedCategory && !categories.includes(category)))) {
      setCategory(topCategory);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, rankedCategories]);

  // Responsibility A: Modal open/close transitions & fresh Add-mode reset.
  // Runs ONLY when `isActuallyOpen` or `editTransactionId` changes — never
  // when transactions, accounts, categories, exchange rates, sync, or
  // predictor state change in the background.
  useEffect(() => {
    if (!isActuallyOpen) {
      wasOpenRef.current = false;
      initializedEditIdRef.current = null;
      hasUserDraftRef.current = false;
      userPickedAccountRef.current = false;
      userPickedToAccountRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      // Actively blur whatever the browser thinks is focused (e.g. the "Edit"
      // button just tapped in History or a previously focused input).
      // Blurring on open guarantees no lingering focus pulls the viewport or
      // triggers unwanted soft keyboards.
      if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }

    // Reset the add form ONLY on closed → open (or edit → add) transition.
    if (!editTransactionId && (justOpened || initializedEditIdRef.current !== null)) {
      initializedEditIdRef.current = null;
      hasUserDraftRef.current = false;
      userPickedAccountRef.current = false;
      userPickedToAccountRef.current = false;

      const curAccounts = accountsRef.current;
      const curCategories = categoriesRef.current;
      const curRankedAccounts = rankedAccountsRef.current;
      const curRankedCategories = rankedCategoriesRef.current;

      setTxType("Expense");
      setModalCurrency(currencyRef.current);
      setShowCurrencyPicker(false);
      setAmount("");
      setNote("");
      setDate(formatLocalDate());
      setStatus("cleared");
      setIsClaimable(false);
      setExcludeFromVelocity(null);
      setShowMoreOptions(false);
      setCreditCardTxType("purchase");
      setUserPickedCategory(false);
      setDismissedForNote("");
      setPrediction(null);
      setAmountError(null);
      setAccountError(null);

      setAccount(prev => (prev && curAccounts.includes(prev) ? prev : curRankedAccounts[0] || curAccounts[0] || ""));
      setToAccount(prev => (prev && curAccounts.includes(prev) ? prev : curRankedAccounts[1] || curRankedAccounts[0] || curAccounts[1] || curAccounts[0] || ""));
      setCategory(prev => (prev && curCategories.includes(prev) ? prev : curRankedCategories[0] || curCategories[0] || "Food"));
    }
  }, [isActuallyOpen, editTransactionId]);

  // Responsibility B: Load existing transaction in Edit mode.
  // Fires ONLY when `editTransactionId` changes to X or when X first becomes
  // available before the form has been initialized for X. Never overwrites
  // once initialized or if the user already started typing into the current tx.
  useEffect(() => {
    if (!isActuallyOpen || !editTransactionId || !editTransaction) return;
    if (initializedEditIdRef.current === editTransactionId) return;
    // If switching directly from one edit ID to another while open, allow
    // loading the new target transaction and clear the prior draft flag.
    const switchingEditTarget =
      initializedEditIdRef.current !== null && initializedEditIdRef.current !== editTransactionId;
    if (!switchingEditTarget && hasUserDraftRef.current) return;

    initializedEditIdRef.current = editTransactionId;
    hasUserDraftRef.current = false;
    userPickedAccountRef.current = true;
    userPickedToAccountRef.current = true;

    const curAccounts = accountsRef.current;
    const curAccountObjects = accountObjectsRef.current;
    const curCategories = categoriesRef.current;

    setTxType(editTransaction.type as TxType);
    setModalCurrency(currencyRef.current);
    setShowCurrencyPicker(false);
    setCategory(editTransaction.category || curCategories[0] || "Food");

    const matchedAccObj = editTransaction.account_id
      ? curAccountObjects.find(a => a.id === editTransaction.account_id)
      : curAccountObjects.find(a => a.name === editTransaction.account);
    const matchedAcc = matchedAccObj?.name || editTransaction.account;
    setModalCurrency(matchedAccObj?.currencyCode || currencyRef.current);
    setAccount(matchedAcc || curAccounts[0] || "Bank (MBB)");

    if (editTransaction.to_account || editTransaction.to_account_id) {
      const matchedTo = editTransaction.to_account_id
        ? curAccountObjects.find(a => a.id === editTransaction.to_account_id)?.name || editTransaction.to_account
        : editTransaction.to_account;
      setToAccount(matchedTo || curAccounts[1] || curAccounts[0] || "");
    }

    setAmount(String(editTransaction.amount));
    setNote(editTransaction.note || "");
    setDate(
      editTransaction.date
        ? getLocalDateKeyFromIso(editTransaction.date)
        : formatLocalDate()
    );
    setStatus((editTransaction.status as "cleared" | "pending") || "cleared");
    setIsClaimable(editTransaction.is_claimable === true);
    setExcludeFromVelocity(
      editTransaction.exclude_from_velocity === true || editTransaction.exclude_from_velocity === false
        ? editTransaction.exclude_from_velocity
        : null
    );
    setShowMoreOptions(
      editTransaction.pool_entry_type === "pool_personal_share"
        ? editTransaction.exclude_from_velocity === true
        : editTransaction.pool_entry_type === "pool_drawdown"
          ? false
          : editTransaction.exclude_from_velocity === true || editTransaction.exclude_from_velocity === false
    );
    setCreditCardTxType(editTransaction.credit_card_tx_type || "purchase");
    setUserPickedCategory(true); // Editing an existing tx — respect its category
    setDismissedForNote("");
    setPrediction(null);
    setAmountError(null);
    setAccountError(null);
  }, [isActuallyOpen, editTransactionId, editTransaction]);

  // Load the predictor model from in-memory cache first; only read IndexedDB
  // once in the background if not yet cached. Never blocks typing.
  useEffect(() => {
    if (!isActuallyOpen) return;
    const userId = session?.user?.id;
    const cached = getCachedModel(userId);
    if (cached) {
      setPredictorModel(cached);
      return;
    }
    let cancelled = false;
    loadModel(userId)
      .then((m) => {
        if (!cancelled) setPredictorModel(m);
      })
      .catch(() => {
        if (!cancelled) setPredictorModel({});
      });
    return () => {
      cancelled = true;
    };
  }, [isActuallyOpen, session?.user?.id]);

  // Debounced category prediction (200ms) so typing in the note field stays
  // instantaneous — controlled `note` state updates synchronously, while
  // tokenisation & scoring run only after a brief pause.
  const txCount = transactions.length;
  useEffect(() => {
    if (!predictorModel || txType !== "Expense" || editTransactionId || userPickedCategory || !note || note === dismissedForNote) {
      setPrediction(null);
      return;
    }

    const timer = setTimeout(() => {
      const p = predict(predictorModel, note, txCount);
      if (p && p.category === category) {
        setPrediction(null);
        return;
      }
      if (p && !categories.includes(p.category)) {
        setPrediction(null);
        return;
      }
      setPrediction(p);
    }, 200);

    return () => clearTimeout(timer);
  }, [note, txType, editTransactionId, userPickedCategory, dismissedForNote, predictorModel, txCount, category, categories]);

  const handleSelectAccount = useCallback((val: string) => {
    userPickedAccountRef.current = true;
    setAccount(val);
    setAccountError(prev => (prev ? null : prev));
  }, []);

  const handleSelectToAccount = useCallback((val: string) => {
    userPickedToAccountRef.current = true;
    setToAccount(val);
  }, []);

  const handleSelectCategory = useCallback((c: string) => {
    setCategory(c);
    setUserPickedCategory(true);
  }, []);

  const handleToggleClaimable = useCallback(() => {
    setIsClaimable(prev => !prev);
  }, []);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 100) handleClose();
  };

  const handleClose = useCallback(() => {
    setIsSubmitting(false);
    setAmountError(null);
    setAccountError(null);
    setEditTransactionId(null);
    onClose();
  }, [onClose, setEditTransactionId]);

  useBackButtonDismiss(isActuallyOpen, handleClose);

  // Keyboard accessibility: dismiss modal on Escape key
  useEffect(() => {
    if (!isActuallyOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isActuallyOpen, handleClose]);

  // ─── Derived state for the Options row ─────────────────────────────────
  //
  // Velocity exclusion semantics (simplified from an earlier three-state
  // cycle that proved confusing in practice):
  //
  //   • `null` — defer to the category rule (Bills / Subs / Utilities /
  //     Savings / Transfer auto-exclude; everything else auto-includes).
  //   • `true` / `false` — user-set override that DIFFERS from the
  //     category rule. We never store a `true` when the category already
  //     auto-excludes, nor a `false` when the category already auto-
  //     includes — those cases collapse back to `null` so the override
  //     badge only ever appears when it's meaningful.
  //
  // The UI is therefore a plain two-state toggle: it shows the EFFECTIVE
  // excluded-or-not state, and tapping flips against whatever the
  // category rule says. An amber dot appears when (and only when) the
  // user has actively overridden the category rule.
  const catLower = (category || "").trim().toLowerCase();
  const isCategoryAutoExcluded = AUTO_EXCLUDE_CATEGORIES.has(catLower);
  const isPoolPersonalShare = editTransaction?.pool_entry_type === "pool_personal_share";
  const isPoolDrawdown = editTransaction?.pool_entry_type === "pool_drawdown";
  const isDefaultExcluded = isPoolPersonalShare ? false : isCategoryAutoExcluded;
  const effectivelyExcluded = isPoolDrawdown
    ? true
    : excludeFromVelocity === true
      ? true
      : excludeFromVelocity === false
        ? false
        : isDefaultExcluded;
  // "Override active" = user has set the row to something other than what
  // the default rule would produce on its own.
  const isVelocityOverride =
    !isPoolDrawdown &&
    excludeFromVelocity !== null &&
    excludeFromVelocity !== isDefaultExcluded;

  const cycleVelocity = () => {
    if (isPoolDrawdown) return;
    // Simple flip of the EFFECTIVE state.
    //   - If flipping lands on the default rule → store null
    //     (no override). This automatically clears a stale badge when the
    //     user toggles back to the default.
    //   - Otherwise store the flipped boolean.
    const nextEffective = !effectivelyExcluded;
    setExcludeFromVelocity(
      nextEffective === isDefaultExcluded ? null : nextEffective
    );
    NativeHaptics.lightTick();
  };

  return (
    <AnimatePresence>
      {isActuallyOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            aria-hidden="true"
            className="absolute inset-0 bg-black/45 backdrop-blur-sm"
          />
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={0.2}
            onDragEnd={handleDragEnd}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tx-modal-title"
            className="relative z-10 w-full max-w-2xl bg-card rounded-t-[2rem] md:rounded-[2rem] border border-border/50 shadow-heavy flex flex-col max-h-[92dvh] md:max-h-[85dvh] overflow-hidden"
          >
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="w-full pt-3 pb-2 flex md:hidden justify-center cursor-grab active:cursor-grabbing touch-none shrink-0"
              aria-hidden="true"
            >
              <div className="w-12 h-1.5 bg-border rounded-full" />
            </div>

            <div className="px-6 pt-2 md:pt-6 pb-4 overflow-y-auto hide-scrollbar flex-1 min-h-0">
              <div className="flex items-center justify-between mb-3">
                <h2 id="tx-modal-title" className="text-xl font-bold">{editTransactionId ? "Edit" : "New"} Transaction</h2>
                <button type="button" aria-label="Close" onClick={handleClose} className="p-2 bg-muted rounded-full text-muted-foreground hover:text-foreground transition-colors">
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              {isPoolLocked && (
                <div className="mb-4 p-3.5 rounded-2xl bg-teal-500/10 border border-teal-500/30 flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="flex-1 min-w-0 text-xs">
                    <p className="font-bold text-teal-700 dark:text-teal-300">
                      Shared Pool Entry (Amount &amp; Account Locked)
                    </p>
                    <p className="text-muted-foreground mt-0.5 leading-snug">
                      Only date, category, and note can be edited here to protect pool reserves. To adjust amounts or undo a cycle, manage this entry in{" "}
                      <Link
                        href="/hub/shared-pools"
                        onClick={handleClose}
                        className="font-bold text-teal-600 dark:text-teal-400 underline"
                      >
                        Hub → Shared Pools
                      </Link>
                      .
                    </p>
                  </div>
                </div>
              )}

              <SegmentedControl value={txType} onChange={setTxType} disabled={isPoolLocked} />

              {/* Amount block — tightened padding (py-4 vs old py-6). The RM/SGD/USD/JPY
                  picker that was a row of 4 full-size pills is now collapsed into a
                  single compact currency chip next to the amount. Tapping the chip
                  expands the picker inline only when the user actually needs a
                  non-base currency — which in practice is <5% of saves. */}
              <div
                className={cn(
                  "mb-4 py-4 px-4 rounded-3xl transition-all border",
                  amountError
                    ? "bg-rose-500/10 border-rose-500/80 ring-2 ring-rose-500/20"
                    : "bg-muted/50 border-transparent"
                )}
              >
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={isPoolLocked}
                    onClick={() => !isPoolLocked && setShowCurrencyPicker(v => !v)}
                    aria-label={`Currency ${modalCurrency} — tap to change`}
                    aria-expanded={showCurrencyPicker}
                    className={cn(
                      "flex items-center gap-1 bg-card border border-border/50 rounded-lg px-2 py-1 shrink-0 shadow-sm transition-all",
                      isPoolLocked ? "opacity-60 cursor-not-allowed" : "active:scale-95"
                    )}
                  >
                    <span className="text-[10px] font-black tracking-wider text-foreground">
                      {modalCurrency}
                    </span>
                    <ChevronDown
                      className={`w-3 h-3 text-muted-foreground transition-transform ${showCurrencyPicker ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                  <input
                    ref={amountInputRef}
                    type="number"
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-label="Amount"
                    aria-invalid={!!amountError}
                    disabled={isPoolLocked}
                    value={amount}
                    onChange={(e) => {
                      if (isPoolLocked) return;
                      hasUserDraftRef.current = true;
                      setAmount(e.target.value);
                      if (amountError) setAmountError(null);
                    }}
                    className={cn(
                      "bg-transparent text-5xl font-black tabular-nums outline-none flex-1 min-w-0 text-center placeholder:text-muted",
                      amountError ? "text-rose-500" : "text-foreground",
                      isPoolLocked && "opacity-70 cursor-not-allowed"
                    )}
                  />
                </div>

                {amountError && (
                  <p role="alert" className="text-xs font-bold text-rose-500 text-center mt-2 animate-in fade-in slide-in-from-top-1 duration-200">
                    {amountError}
                  </p>
                )}

                <div
                  className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                    showCurrencyPicker ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
                  )}
                  aria-hidden={!showCurrencyPicker}
                >
                  <div className="overflow-hidden">
                    <div className="flex bg-muted p-1 rounded-xl mt-3 mx-auto w-fit">
                      {["RM", "SGD", "USD", "JPY"].map(c => (
                        <button
                          key={c}
                          type="button"
                          tabIndex={showCurrencyPicker ? 0 : -1}
                          onClick={() => { setModalCurrency(c); setShowCurrencyPicker(false); }}
                          style={modalCurrency === c ? { backgroundColor: accentColor, color: "#fff" } : {}}
                          className={`px-3 py-1.5 text-[10px] font-black tracking-wider rounded-lg transition-colors ${modalCurrency === c ? "shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {(() => {
                  const targetCur = selectedAcc?.currencyCode || currency;
                  const normModal = modalCurrency.trim().toUpperCase();
                  const normTarget = targetCur.trim().toUpperCase();
                  const sameCurrency =
                    normModal === normTarget ||
                    ((normModal === "RM" || normModal === "MYR") && (normTarget === "RM" || normTarget === "MYR"));
                  if (sameCurrency || !amount || isNaN(Number(amount)) || Number(amount) <= 0) {
                    return null;
                  }
                  const conv = convertCurrencySafe(Number(amount), modalCurrency, targetCur, {
                    liveRates: exchangeRates,
                  });
                  if (!conv.isKnown) {
                    return (
                      <p className="mt-2 text-xs font-bold text-amber-500 bg-amber-500/10 px-3 py-1 rounded-lg border border-amber-500/30 w-fit mx-auto">
                        Exchange rate unavailable for {modalCurrency} → {targetCur}
                      </p>
                    );
                  }
                  return (
                    <p className="mt-2 text-xs font-bold text-muted-foreground bg-background px-3 py-1 rounded-lg border border-border/50 w-fit mx-auto">
                      ≈ {targetCur} {conv.amount.toFixed(2)} (saved in {targetCur})
                    </p>
                  );
                })()}
              </div>

              <div className="space-y-5">
                {txType === "Transfer" ? (
                  <div className="p-4 bg-muted/30 rounded-2xl border border-border/50 flex flex-col gap-3">
                    <AdaptiveFastSelect
                      label="From Account"
                      items={rankedAccounts}
                      value={account}
                      onChange={handleSelectAccount}
                      accentColor={accentColor}
                      pinnedItems={pinnedAccounts}
                      onTogglePin={(val) => void togglePinAccount(val)}
                      getBadge={(item) =>
                        creditCardKeys.has(item.toLowerCase()) ? (
                          <CreditCard className="w-3 h-3 opacity-75" aria-hidden="true" />
                        ) : null
                      }
                      searchPlaceholder="Search accounts..."
                      disabled={isPoolLocked}
                    />
                    <div className="flex justify-center rounded-full relative z-10 w-full -my-1">
                      <div className="bg-card border border-border p-1 rounded-full shadow-sm text-muted-foreground">
                        <ArrowRight className="w-3.5 h-3.5 rotate-90" />
                      </div>
                    </div>
                    <AdaptiveFastSelect
                      label="To Account"
                      items={rankedAccounts}
                      value={toAccount}
                      onChange={handleSelectToAccount}
                      accentColor={accentColor}
                      pinnedItems={pinnedAccounts}
                      onTogglePin={(val) => void togglePinAccount(val)}
                      getBadge={(item) =>
                        creditCardKeys.has(item.toLowerCase()) ? (
                          <CreditCard className="w-3 h-3 opacity-75" aria-hidden="true" />
                        ) : null
                      }
                      searchPlaceholder="Search accounts..."
                      disabled={isPoolLocked}
                    />
                    {accounts.length < 2 ? (
                      <p className="text-[11px] font-semibold text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-xl text-center mt-1">
                        ⚠️ Transfers require at least two accounts.
                      </p>
                    ) : account && toAccount && account === toAccount ? (
                      <p className="text-[11px] font-semibold text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-xl text-center mt-1">
                        ⚠️ Source and destination accounts cannot be the same.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div>
                    <AdaptiveFastSelect
                      label="Account"
                      items={rankedAccounts}
                      value={account}
                      onChange={handleSelectAccount}
                      accentColor={accentColor}
                      pinnedItems={pinnedAccounts}
                      onTogglePin={(val) => void togglePinAccount(val)}
                      getBadge={(item) =>
                        creditCardKeys.has(item.toLowerCase()) ? (
                          <CreditCard className="w-3 h-3 opacity-75" aria-hidden="true" />
                        ) : null
                      }
                      searchPlaceholder="Search accounts..."
                      disabled={isPoolLocked}
                    />
                    {accountError && (
                      <p role="alert" className="text-[11px] font-semibold text-rose-500 mt-1 animate-in fade-in">
                        {accountError}
                      </p>
                    )}
                  </div>
                )}

                {/* Credit Card Transaction Context & Classification */}
                <CreditCardContextBanner
                  txType={txType}
                  isCreditCardSource={isCreditCardSource}
                  isCreditCardDest={isCreditCardDest}
                  account={account}
                  toAccount={toAccount}
                  creditCardTxType={creditCardTxType}
                  setCreditCardTxType={setCreditCardTxType}
                  isPoolLocked={isPoolLocked}
                  onOpenDetailedPayment={() => {
                    handleClose();
                    openCreditCardPayment(toAccount);
                  }}
                />

                {txType !== "Transfer" && txType !== "Income" && (
                  <div className="space-y-1.5">
                    {/*
                      Smart Suggestion Pill — appears only when the predictor
                      is confident. One tap applies the suggestion (and also
                      teaches the model by later save). X dismisses for the
                      current note only.
                    */}
                    <AnimatePresence>
                      {prediction && (
                        <motion.button
                          key={prediction.category}
                          type="button"
                          initial={{ opacity: 0, y: -4, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -4, scale: 0.96 }}
                          transition={{ type: "spring", damping: 20, stiffness: 320 }}
                          onClick={() => {
                            setCategory(prediction.category);
                            setUserPickedCategory(true);
                            setPrediction(null);
                            NativeHaptics.lightTick();
                          }}
                          aria-label={`Use suggested category ${prediction.category}`}
                          className="w-full mb-1 flex items-center gap-2.5 bg-card border border-border/50 rounded-xl px-3 py-2 shadow-sm hover:border-primary/40 active:scale-[0.99] transition-all text-left"
                          style={{ borderColor: `${accentColor}33` }}
                        >
                          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            Looks like{" "}
                            <span className="font-black" style={{ color: accentColor }}>
                              {prediction.category}
                            </span>
                            ?
                          </span>
                          <span
                            role="presentation"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDismissedForNote(note);
                              setPrediction(null);
                            }}
                            className="ml-auto text-muted-foreground/70 hover:text-muted-foreground p-0.5 cursor-pointer"
                            aria-hidden="true"
                          >
                            <X className="w-3 h-3" />
                          </span>
                        </motion.button>
                      )}
                    </AnimatePresence>
                    <AdaptiveFastSelect
                      label="Category"
                      items={rankedCategories}
                      value={category}
                      onChange={handleSelectCategory}
                      accentColor={accentColor}
                      pinnedItems={pinnedCategories}
                      onTogglePin={(val) => void togglePinCategory(val)}
                      searchPlaceholder="Search categories..."
                    />
                  </div>
                )}

                {txType === "Income" && (
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Status</label>
                    <div className={cn("flex bg-muted p-1 rounded-2xl w-full", isPoolLocked && "opacity-60 pointer-events-none")}>
                      {(["cleared", "pending"] as const).map(s => (
                        <button
                          key={s}
                          type="button"
                          disabled={isPoolLocked}
                          onClick={() => !isPoolLocked && setStatus(s)}
                          className={cn(
                            "flex-1 py-2 text-sm font-semibold rounded-xl relative z-10 transition-colors",
                            status === s ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {status === s && (
                            <motion.div
                              layoutId="status-active"
                              className={`absolute inset-0 rounded-xl -z-10 shadow-sm ${s === "cleared" ? "bg-emerald-500" : "bg-amber-500"}`}
                              transition={{ type: "spring", stiffness: 300, damping: 25 }}
                            />
                          )}
                          {s === "cleared" ? "Cleared (In Bank)" : "Pending"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Compact Options row + Collapsible secondary fields */}
                {txType === "Expense" ? (
                  <TransactionOptionsRow
                    isPoolLocked={isPoolLocked}
                    isPoolDrawdown={isPoolDrawdown}
                    isClaimable={isClaimable}
                    onToggleClaimable={handleToggleClaimable}
                    showMoreOptions={showMoreOptions}
                    onToggleMoreOptions={() => setShowMoreOptions(v => !v)}
                    isVelocityOverride={isVelocityOverride}
                    effectivelyExcluded={effectivelyExcluded}
                    onCycleVelocity={cycleVelocity}
                    accentColor={accentColor}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions(v => !v)}
                    aria-expanded={showMoreOptions}
                    className={cn(
                      "w-full px-3 py-2 rounded-xl text-[11px] font-bold tracking-wide transition-colors border flex items-center justify-center gap-1.5 active:scale-[0.98]",
                      showMoreOptions
                        ? "bg-muted text-foreground border-border"
                        : "bg-muted/60 text-muted-foreground border-border/60 hover:bg-muted"
                    )}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{showMoreOptions ? "Hide Date & Note" : "More options (Date · Note)"}</span>
                    {(date !== formatLocalDate() || note.trim().length > 0) && !showMoreOptions && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                    )}
                  </button>
                )}

                <AnimatePresence initial={false}>
                  {showMoreOptions && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18 }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-2 pt-0.5 pb-1">
                        <CustomDatePicker
                          value={date}
                          onChange={setDate}
                          accentColor={accentColor}
                        />

                        <input
                          type="text"
                          placeholder="Sub-category / Note (Optional)"
                          aria-label="Note"
                          value={note}
                          onChange={(e) => {
                            hasUserDraftRef.current = true;
                            setNote(e.target.value);
                          }}
                          className="w-full bg-muted text-sm px-4 py-2.5 rounded-xl border border-border/50 text-foreground outline-none focus:ring-2 focus:ring-primary/20 transition-all font-medium placeholder:text-muted-foreground/70"
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="shrink-0 px-6 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] md:pb-5 border-t border-border/50 bg-card/95 backdrop-blur-md">
              <button
                type="button"
                disabled={isSubmitting}
                style={{ backgroundColor: accentColor, boxShadow: `0 0 15px ${accentColor}4D` }}
                className={cn(
                  "w-full text-white py-3.5 rounded-xl font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2",
                  isSubmitting && "opacity-70 cursor-not-allowed pointer-events-none"
                )}
                  onClick={async () => {
                    if (isSubmitting) return;
                    const parsedAmount = Number(amount);
                    if (!amount || isNaN(parsedAmount) || !isFinite(parsedAmount) || parsedAmount <= 0) {
                      setAmountError("Please enter a valid positive amount.");
                      NativeHaptics.errorShake();
                      triggerToast("⚠️ Please enter a valid positive amount.");
                      return;
                    }
                    if (parsedAmount > 999999999.99) {
                      setAmountError("Amount exceeds maximum supported limit.");
                      NativeHaptics.errorShake();
                      triggerToast("⚠️ Amount exceeds maximum supported limit.");
                      return;
                    }

                    if (!account || !account.trim()) {
                      setAccountError("Please select an account.");
                      NativeHaptics.errorShake();
                      triggerToast("⚠️ Please select an account.");
                      return;
                    }

                    if (txType === "Transfer") {
                      if (accounts.length < 2) {
                        NativeHaptics.errorShake();
                        triggerToast("⚠️ Transfers require at least two accounts.");
                        return;
                      }
                      if (!toAccount || !toAccount.trim()) {
                        NativeHaptics.errorShake();
                        triggerToast("⚠️ Please select a destination account.");
                        return;
                      }
                      if (account.trim().toLowerCase() === toAccount.trim().toLowerCase()) {
                        NativeHaptics.errorShake();
                        triggerToast("⚠️ Source and destination accounts cannot be the same.");
                        return;
                      }
                    }

                    if (txType === "Expense" && (!category || !category.trim())) {
                      NativeHaptics.errorShake();
                      triggerToast("⚠️ Please select a category.");
                      return;
                    }

                    const parsedDate = new Date(date);
                    if (isNaN(parsedDate.getTime())) {
                      NativeHaptics.errorShake();
                      triggerToast("⚠️ Please enter a valid date.");
                      return;
                    }

                    setIsSubmitting(true);

                    try {
                      // 🎈 The Derry Easter Egg
                      const isDerry = Number(amount) === 6.66 || note.toLowerCase().includes('pennywise');
                      if (isDerry) {
                        triggerDerry();
                      }

                      const resolvedAcc =
                        accountLookup.get(account) || accountLookup.get(account.trim().toLowerCase());
                      const resolvedToAcc = txType === "Transfer"
                        ? (accountLookup.get(toAccount) || accountLookup.get(toAccount.trim().toLowerCase()))
                        : undefined;

                      // Multi-currency integrity: convert foreign modalCurrency into the
                      // account's native currency using verified exchange rates before saving.
                      const targetCurrency = resolvedAcc?.currencyCode || currency;
                      const normModal = modalCurrency.trim().toUpperCase();
                      const normTarget = targetCurrency.trim().toUpperCase();
                      const isSameCur =
                        normModal === normTarget ||
                        ((normModal === "RM" || normModal === "MYR") && (normTarget === "RM" || normTarget === "MYR"));

                      let finalAmount = roundCurrency(parsedAmount);
                      let finalNote = note;
                      if (!isSameCur) {
                        const conv = convertCurrencySafe(parsedAmount, modalCurrency, targetCurrency, {
                          liveRates: exchangeRates,
                        });
                        if (!conv.isKnown || !Number.isFinite(conv.amount) || conv.amount <= 0) {
                          setAmountError(`Exchange rate unavailable to convert ${modalCurrency} → ${targetCurrency}.`);
                          NativeHaptics.errorShake();
                          setIsSubmitting(false);
                          return;
                        }
                        finalAmount = roundCurrency(conv.amount);
                        const origTag = `(${modalCurrency} ${parsedAmount})`;
                        if (!finalNote.includes(origTag)) {
                          finalNote = finalNote.trim() ? `${finalNote.trim()} ${origTag}` : origTag;
                        }
                      }

                      let effectiveCcTxType: CreditCardTxType | null = null;
                      if (txType === "Expense" && resolvedAcc?.kind === "credit_card") {
                        effectiveCcTxType = creditCardTxType || "purchase";
                      } else if (txType === "Transfer" && resolvedToAcc?.kind === "credit_card") {
                        effectiveCcTxType = "repayment";
                      } else if (txType === "Income" && resolvedAcc?.kind === "credit_card") {
                        effectiveCcTxType = creditCardTxType === "cashback" ? "cashback" : "refund";
                      }

                      const preservedClaimStatus =
                        txType === "Expense" && isClaimable
                          ? (editTransaction?.claim_status === "cleared" ? "cleared" : "pending")
                          : "none";

                      const payload = {
                        type: txType,
                        amount: finalAmount,
                        category:
                          txType === "Transfer"
                            ? "Transfer"
                            : txType === "Income"
                              ? ""
                              : category,
                        account,
                        account_id: resolvedAcc?.id,
                        to_account: txType === "Transfer" ? toAccount : undefined,
                        to_account_id: resolvedToAcc?.id,
                        note: finalNote,
                        date: parseLocalDateToIso(date, editTransaction?.date),
                        status: txType === "Income" ? status : "cleared",
                        is_claimable: txType === "Expense" ? isClaimable : false,
                        claim_status: preservedClaimStatus,
                        exclude_from_velocity:
                          txType === "Expense" ? excludeFromVelocity : null,
                        credit_card_tx_type: effectiveCcTxType,
                      };

                      const actionLabel =
                        txType === "Transfer" && resolvedToAcc?.kind === "credit_card"
                          ? "Repayment"
                          : txType;

                      if (editTransactionId) {
                        const updatePayload = isPoolLocked
                          ? {
                            note: finalNote,
                            date: parseLocalDateToIso(date, editTransaction?.date),
                            ...(editTransaction?.type === "Expense" ? { category } : {}),
                            ...(editTransaction?.pool_entry_type === "pool_personal_share"
                              ? { exclude_from_velocity: excludeFromVelocity }
                              : {}),
                          }
                          : payload;
                        const updateRes = await updateTransaction(editTransactionId, updatePayload);
                        if (updateRes.success) {
                          triggerToast(`✅ ${actionLabel} updated successfully!`);
                          handleClose();
                        } else {
                          NativeHaptics.errorShake();
                          triggerToast(`❌ Update failed: ${updateRes.error || "Please try again."}`);
                        }
                      } else {
                        const saveRes = await addTransaction(payload);
                        if (saveRes.success) {
                          if (saveRes.status === "synced") {
                            triggerToast(`✅ ${actionLabel} saved!`);
                          } else {
                            triggerToast(`⏳ ${actionLabel} saved offline (Pending Sync)`);
                          }
                          handleClose();
                        } else {
                          NativeHaptics.errorShake();
                          triggerToast(`❌ Save failed: ${saveRes.error || "Please try again."}`);
                        }
                      }
                    } catch (err) {
                      console.error("Save transaction error:", err);
                      triggerToast("❌ An unexpected error occurred while saving.");
                    } finally {
                      setIsSubmitting(false);
                    }
                  }}
                >
                  {isSubmitting
                    ? "Saving..."
                    : editTransactionId
                      ? "Update Record"
                      : txType === "Transfer" && selectedToAcc?.kind === "credit_card"
                        ? "Save Repayment"
                        : `Save ${txType}`}
                </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
