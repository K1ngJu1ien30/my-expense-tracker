"use client";

import { useEffect } from "react";
import { motion, useMotionValue, useTransform, animate } from "framer-motion";

/**
 * Currency value that smoothly animates from its previous value to the new
 * one over ~500ms. Uses framer-motion's `animate(motionValue)` so we don't
 * re-render on every tween frame — only the text node updates.
 */
export default function AnimatedCurrency({
  value,
  format,
}: {
  value: number;
  format: (n: number) => string;
}) {
  const mv = useMotionValue(value);
  const rendered = useTransform(mv, (latest) => format(latest));

  useEffect(() => {
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduce) {
      mv.set(value);
      return;
    }

    const controls = animate(mv, value, {
      duration: 0.5,
      ease: [0.22, 1, 0.36, 1],
    });
    return () => controls.stop();
  }, [value, mv]);

  return <motion.span>{rendered}</motion.span>;
}
