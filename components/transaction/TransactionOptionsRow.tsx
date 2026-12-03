"use client";

import { memo } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

const OptionChip = memo(function OptionChip({
  active,
  label,
  onClick,
  accentColor,
  badge,
  ariaLabel,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  accentColor: string;
  badge?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={ariaLabel || label}
      onClick={onClick}
      className={cn(
        "relative flex-1 px-3 py-2.5 rounded-xl text-[11px] font-bold tracking-wide transition-colors border active:scale-[0.97]",
        active
          ? "text-white shadow-sm"
          : "bg-muted text-muted-foreground border-border hover:bg-border"
      )}
      style={active ? { backgroundColor: accentColor, borderColor: accentColor } : {}}
    >
      {label}
      {badge && (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-card"
        />
      )}
    </button>
  );
});

export function TransactionOptionsRow({
  isPoolLocked,
  isPoolDrawdown,
  isClaimable,
  onToggleClaimable,
  showMoreOptions,
  onToggleMoreOptions,
  isVelocityOverride,
  effectivelyExcluded,
  onCycleVelocity,
  accentColor,
}: {
  isPoolLocked: boolean;
  isPoolDrawdown: boolean;
  isClaimable: boolean;
  onToggleClaimable: () => void;
  showMoreOptions: boolean;
  onToggleMoreOptions: () => void;
  isVelocityOverride: boolean;
  effectivelyExcluded: boolean;
  onCycleVelocity: () => void;
  accentColor: string;
}) {
  if (isPoolDrawdown) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {!isPoolLocked && (
          <OptionChip
            active={isClaimable}
            label={isClaimable ? "✓ Claimable" : "Claimable"}
            onClick={onToggleClaimable}
            accentColor={accentColor}
            ariaLabel="Mark as claimable or split bill"
          />
        )}
        <button
          type="button"
          onClick={onToggleMoreOptions}
          aria-label="More options"
          aria-expanded={showMoreOptions}
          className={cn(
            "px-3 py-2.5 rounded-xl text-[11px] font-bold tracking-wide transition-colors border active:scale-[0.97] flex items-center gap-1.5 shrink-0",
            showMoreOptions || isVelocityOverride
              ? "bg-muted text-foreground border-border"
              : "bg-muted/60 text-muted-foreground border-border/60 hover:bg-muted"
          )}
        >
          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
          More
          {isVelocityOverride && (
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-amber-500"
            />
          )}
        </button>
      </div>

      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
          showMoreOptions ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
        )}
        aria-hidden={!showMoreOptions}
      >
        <div className="overflow-hidden">
          <div
            className="flex items-center justify-between p-3 bg-muted/30 rounded-xl border border-border/50 cursor-pointer"
            onClick={onCycleVelocity}
            role="button"
            tabIndex={showMoreOptions ? 0 : -1}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onCycleVelocity();
              }
            }}
            aria-label={`Exclude from spending velocity — currently ${effectivelyExcluded ? "excluded" : "included"}${isVelocityOverride ? " (manual override)" : " (by category rule)"}`}
          >
            <div className="min-w-0 flex-1 pr-3">
              <p className="text-xs font-bold text-foreground">Exclude from Velocity</p>
              <p className="text-[10px] text-muted-foreground font-medium mt-0.5 leading-snug">
                {effectivelyExcluded ? (
                  <span className="font-semibold" style={{ color: accentColor }}>
                    Excluded
                  </span>
                ) : (
                  <span className="font-semibold">Included</span>
                )}
                <span className="ml-1 text-muted-foreground/70">
                  {isVelocityOverride ? "— manual override" : "— category rule"}
                </span>
              </p>
            </div>
            <div
              className={`w-10 h-6 rounded-full transition-colors relative flex items-center pointer-events-none shrink-0 ${effectivelyExcluded ? "" : "bg-muted border border-border"}`}
              style={effectivelyExcluded ? { backgroundColor: accentColor } : {}}
            >
              <div
                className={`w-4 h-4 bg-card rounded-full shadow-sm absolute transition-transform ${effectivelyExcluded ? "translate-x-[20px]" : "translate-x-[3px]"}`}
              />
              {isVelocityOverride && (
                <div
                  className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-card"
                  aria-hidden="true"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
