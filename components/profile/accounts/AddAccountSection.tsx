"use client";

import { useState } from "react";
import { Plus, Landmark, Wallet, Smartphone, PiggyBank, CreditCard, TrendingUp } from "lucide-react";
import type { Account, AccountKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NativeHaptics } from "@/lib/haptics";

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

export function AddAccountSection({
  accountObjects,
  addAccount,
  addCreditCardAccount,
  triggerToast,
  accentColor,
}: {
  accountObjects: Account[];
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
  triggerToast: (msg: string) => void;
  accentColor: string;
}) {
  const [newAccount, setNewAccount] = useState("");
  const [newAccountCurrency, setNewAccountCurrency] = useState<string>("RM");
  const [newAccountKind, setNewAccountKind] = useState<AccountKind>("bank");
  const [newAccountOpeningBalance, setNewAccountOpeningBalance] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);

  const [issuer, setIssuer] = useState("");
  const [cardLastFour, setCardLastFour] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [statementDay, setStatementDay] = useState("15");
  const [gracePeriodDays, setGracePeriodDays] = useState("20");
  const [apr, setApr] = useState("");
  const [reminderDaysBefore, setReminderDaysBefore] = useState("3");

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

  return (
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
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[10px] font-bold rounded-lg border transition-all ${
                  isSelected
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
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded border transition-colors ${
                        reminderDaysBefore === String(d)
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

        <div className="flex items-center gap-2 pt-0.5">
          <div className="flex gap-1.5 flex-1">
            {CURRENCIES.map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setNewAccountCurrency(cur)}
                style={newAccountCurrency === cur ? { backgroundColor: accentColor, color: "#fff" } : {}}
                className={`flex-1 py-1.5 text-[10px] font-black tracking-wider rounded-lg transition-all ${
                  newAccountCurrency === cur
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
  );
}
