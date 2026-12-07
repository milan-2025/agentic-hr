"use client";

import { motion, type HTMLMotionProps } from "motion/react";
import { EASE_OUT, DURATION } from "./tokens";

type FadeInProps = HTMLMotionProps<"div"> & {
  /** Seconds to wait before starting. */
  delay?: number;
  /** Vertical offset (px) to slide in from. */
  y?: number;
  /** Only animate when scrolled into view (default: animate on mount). */
  inView?: boolean;
};

/** Fade + slight slide up. Uses only opacity/transform (GPU-friendly). */
export function FadeIn({ delay = 0, y = 8, inView = false, children, ...rest }: FadeInProps) {
  const target = { opacity: 1, y: 0 };
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      {...(inView
        ? { whileInView: target, viewport: { once: true, margin: "-40px" } }
        : { animate: target })}
      transition={{ duration: DURATION.base, ease: EASE_OUT, delay }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
