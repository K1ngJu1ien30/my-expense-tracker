"use client";

import React from "react";
import { Gauge, Receipt, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

export function TransactionOptionsRow({
  isExpense,
  isPoolLocked,
  isPoolDrawdown,
  isClaimable,
  onToggleClaimable,
  showMoreOptions,
  onToggleMoreOptions,
  isVelocityOverride,
  hasCustomDate,
  effectivelyExcluded,
  onCycleVelocity,
  accentColor,
  children,
}: {
  isExpense: boolean;
  isPoolLocked: boolean;
  isPoolDrawdown: boolean;
  isClaimable: boolean;
  onToggleClaimable: () => void;
  showMoreOptions: boolean;
  onToggleMoreOptions: () => void;
  isVelocityOverride: boolean;
  hasCustomDate: boolean;
  effectivelyExcluded: boolean;
  onCycleVelocity: () => void;
  accentColor: string;
  children?: React.ReactNode;
}) {
  const hasActiveSecondary =
    hasCustomDate || (isExpense && !isPoolDrawdown && (isClaimable || isVelocityOverride));

  const showExpenseTiles = isExpense && !isPoolDrawdown;

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onToggleMoreOptions}
        aria-label="More options"
        aria-expanded={showMoreOptions}
        className={cn(
          "w-full px-3 py-2 rounded-xl text-[11px] font-bold tracking-wide transition-colors border active:scale-[0.98] flex items-center justify-center gap-1.5",
          showMoreOptions || hasActiveSecondary
            ? "bg-slate-100 text-slate-800 border-slate-300 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700"
            : "bg-slate-50 text-slate-500 border-slate-200/70 hover:bg-slate-100 dark:bg-zinc-900/60 dark:text-zinc-400 dark:border-zinc-800"
        )}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        <span>
          {showMoreOptions
            ? "Hide options"
            : showExpenseTiles
            ? "More (Date · Claimable · Velocity)"
            : "More (Date)"}
        </span>
        {hasActiveSecondary && !showMoreOptions && (
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full bg-amber-500"
          />
        )}
      </button>

      {showMoreOptions && (
        <div className="space-y-2 pt-0.5">
          {children}

          {showExpenseTiles && (
            <div className={cn("grid gap-2", isPoolLocked ? "grid-cols-1" : "grid-cols-2")}>
              {!isPoolLocked && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={isClaimable}
                  aria-label="Mark as claimable or split bill"
                  onClick={onToggleClaimable}
                  style={
                    isClaimable
                      ? { backgroundColor: `${accentColor}18`, borderColor: `${accentColor}66` }
                      : undefined
                  }
                  className={cn(
                    "flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98]",
                    isClaimable
                      ? "text-foreground shadow-sm"
                      : "bg-slate-50 dark:bg-zinc-900/60 border-slate-200/80 dark:border-zinc-800 text-muted-foreground hover:bg-slate-100 dark:hover:bg-zinc-800/70"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Receipt
                      className="w-3.5 h-3.5 shrink-0"
                      style={isClaimable ? { color: accentColor } : undefined}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold block truncate text-foreground">
                        Claimable
                      </span>
                      <span className="text-[10px] font-medium block truncate text-muted-foreground leading-tight">
                        {isClaimable ? "Split / Claim" : "Off"}
                      </span>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "w-2.5 h-2.5 rounded-full shrink-0 transition-colors",
                      isClaimable ? "" : "bg-slate-300 dark:bg-zinc-700"
                    )}
                    style={isClaimable ? { backgroundColor: accentColor } : undefined}
                  />
                </button>
              )}

              <button
                type="button"
                role="switch"
                aria-checked={effectivelyExcluded}
                aria-label={`Exclude from spending velocity — currently ${effectivelyExcluded ? "excluded" : "included"}${isVelocityOverride ? " (manual override)" : " (by category rule)"}`}
                onClick={onCycleVelocity}
                style={
                  effectivelyExcluded
                    ? { backgroundColor: `${accentColor}18`, borderColor: `${accentColor}66` }
                    : undefined
                }
                className={cn(
                  "relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98]",
                  effectivelyExcluded
                    ? "text-foreground shadow-sm"
                    : "bg-slate-50 dark:bg-zinc-900/60 border-slate-200/80 dark:border-zinc-800 text-muted-foreground hover:bg-slate-100 dark:hover:bg-zinc-800/70"
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Gauge
                    className="w-3.5 h-3.5 shrink-0"
                    style={effectivelyExcluded ? { color: accentColor } : undefined}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold block truncate text-foreground">
                      Skip Velocity
                    </span>
                    <span className="text-[10px] font-medium block truncate text-muted-foreground leading-tight">
                      {effectivelyExcluded ? "Excluded" : "Included"}
                      {isVelocityOverride ? " · Set" : ""}
                    </span>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={cn(
                    "w-2.5 h-2.5 rounded-full shrink-0 transition-colors",
                    effectivelyExcluded ? "" : "bg-slate-300 dark:bg-zinc-700"
                  )}
                  style={effectivelyExcluded ? { backgroundColor: accentColor } : undefined}
                />
                {isVelocityOverride && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-card"
                  />
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
