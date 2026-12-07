"use client";

import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { formatDisplay, type DisplayFormat } from "@/lib/format";
import { DURATION } from "./tokens";

type CountUpProps = {
  /** Final value. For money formats this is integer paise. */
  value: number;
  format?: DisplayFormat;
  className?: string;
  duration?: number;
};

/**
 * Animated number for salaries, commissions and KPIs. Display-only: intermediate frames are
 * approximate, but the final frame always renders the exact formatted `value`.
 * Writes to the DOM directly (no React re-render per frame) to stay at 60fps on low-end phones.
 */
export function CountUp({ value, format = "number", className, duration }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || !inView) {
      el.textContent = formatDisplay(value, format);
      return;
    }
    const controls = animate(0, value, {
      duration: duration ?? DURATION.countUp,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = formatDisplay(Math.round(v), format);
      },
      onComplete: () => {
        el.textContent = formatDisplay(value, format);
      },
    });
    return () => controls.stop();
  }, [value, format, duration, inView, reduce]);

  return (
    <span ref={ref} className={cn("num", className)} aria-label={formatDisplay(value, format)}>
      {formatDisplay(value, format)}
    </span>
  );
}
