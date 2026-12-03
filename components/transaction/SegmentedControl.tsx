"use client";

import { memo } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export type TxType = "Expense" | "Income" | "Transfer";

export const SegmentedControl = memo(function SegmentedControl({
  value,
  onChange,
  disabled = false,
}: {
  value: TxType;
  onChange: (val: TxType) => void;
  disabled?: boolean;
}) {
  const options: TxType[] = ["Expense", "Income", "Transfer"];
  return (
    <div className={cn("flex bg-muted p-1 rounded-2xl relative w-full mb-5", disabled && "opacity-60 pointer-events-none")}>
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          disabled={disabled}
          onClick={() => !disabled && onChange(opt)}
          className={cn(
            "flex-1 py-2 text-sm font-semibold rounded-xl relative z-10 transition-colors",
            value === opt ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {value === opt && (
            <motion.div
              layoutId="segment-active"
              className="absolute inset-0 bg-primary rounded-xl -z-10 shadow-sm"
              transition={{ type: "spring", stiffness: 300, damping: 25 }}
            />
          )}
          {opt}
        </button>
      ))}
    </div>
  );
});
