"use client";

import { Plus, Trash2, Check } from "lucide-react";
import type { CardRewardRule } from "@/lib/types";

export function CashbackRulesTab({
  cardName,
  displayCurrency,
  isEnabled,
  setIsEnabled,
  monthlyCapStr,
  setMonthlyCapStr,
  minSpendStr,
  setMinSpendStr,
  rules,
  newCatName,
  setNewCatName,
  newCatRate,
  setNewCatRate,
  isSavingRules,
  onApplyDefaults,
  onDeleteRule,
  onAddRule,
  onSaveRules,
}: {
  cardName: string;
  displayCurrency: string;
  isEnabled: boolean;
  setIsEnabled: (v: boolean) => void;
  monthlyCapStr: string;
  setMonthlyCapStr: (v: string) => void;
  minSpendStr: string;
  setMinSpendStr: (v: string) => void;
  rules: CardRewardRule[];
  newCatName: string;
  setNewCatName: (v: string) => void;
  newCatRate: string;
  setNewCatRate: (v: string) => void;
  isSavingRules: boolean;
  onApplyDefaults: () => void;
  onDeleteRule: (category: string) => void;
  onAddRule: () => void;
  onSaveRules: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between p-4 bg-muted/30 rounded-2xl border border-border/50">
        <div className="space-y-0.5">
          <span className="text-xs font-bold text-foreground block">
            Cashback Tracking for {cardName}
          </span>
          <span className="text-[10px] text-muted-foreground">
            Estimate cashback earned based on qualifying spending categories
          </span>
        </div>
        <input
          type="checkbox"
          checked={isEnabled}
          onChange={(e) => setIsEnabled(e.target.checked)}
          className="w-5 h-5 rounded-md accent-primary cursor-pointer"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground">
            Monthly Cashback Cap ({displayCurrency})
          </label>
          <input
            type="number"
            step="1"
            min="0"
            placeholder="e.g. 50 (Optional)"
            value={monthlyCapStr}
            onChange={(e) => setMonthlyCapStr(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-muted/40 border border-border/80 text-foreground text-xs font-semibold outline-none focus:border-primary"
          />
          <span className="text-[9px] text-muted-foreground block">
            Limits maximum estimated reward per cycle
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground">
            Min Spend Required ({displayCurrency})
          </label>
          <input
            type="number"
            step="1"
            min="0"
            placeholder="e.g. 500 (Optional)"
            value={minSpendStr}
            onChange={(e) => setMinSpendStr(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-muted/40 border border-border/80 text-foreground text-xs font-semibold outline-none focus:border-primary"
          />
          <span className="text-[9px] text-muted-foreground block">
            Card spend needed to unlock cashback
          </span>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-muted-foreground">
            Category Cashback Rates
          </label>
          <button
            type="button"
            onClick={onApplyDefaults}
            className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
          >
            Reset to Malaysian Bank Template
          </button>
        </div>

        <div className="space-y-2">
          {rules.map((rule) => (
            <div
              key={rule.category}
              className="p-3 bg-card border border-border/80 rounded-2xl flex items-center justify-between gap-3 shadow-xs"
            >
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-primary" />
                <span className="font-bold text-xs text-foreground">{rule.category}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono font-black text-xs px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  {rule.ratePct}%
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteRule(rule.category)}
                  className="p-1 rounded-lg text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                  aria-label={`Delete ${rule.category} rule`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="p-3 bg-muted/20 border border-dashed border-border/80 rounded-2xl space-y-2">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
            Add Category Rate
          </span>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Category (e.g. Dining, Petrol)"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-card border border-border text-xs font-semibold outline-none text-foreground placeholder:text-muted-foreground/60"
            />
            <div className="relative w-24">
              <input
                type="number"
                step="0.1"
                min="0.1"
                placeholder="5.0"
                value={newCatRate}
                onChange={(e) => setNewCatRate(e.target.value)}
                className="w-full pl-3 pr-6 py-2 rounded-xl bg-card border border-border text-xs font-mono font-bold outline-none text-foreground"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground font-bold">
                %
              </span>
            </div>
            <button
              type="button"
              onClick={onAddRule}
              className="px-3 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90 transition-all flex items-center justify-center cursor-pointer"
              aria-label="Add category rate rule"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onSaveRules}
        disabled={isSavingRules}
        className="w-full py-3.5 rounded-2xl bg-primary text-white font-bold text-xs shadow-soft hover:opacity-95 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        {isSavingRules ? (
          <span>Saving Rules...</span>
        ) : (
          <>
            <Check className="w-4 h-4" />
            <span>Save Cashback Rules</span>
          </>
        )}
      </button>
    </div>
  );
}
