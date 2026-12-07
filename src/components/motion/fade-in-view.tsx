"use client";

import { motion, type HTMLMotionProps } from "motion/react";
import { DURATION, EASE_OUT } from "./tokens";

/** Fade + slide when scrolled into view (below-the-fold content only). */
export function FadeInView({
  delay = 0,
  y = 12,
  ...rest
}: HTMLMotionProps<"div"> & { delay?: number; y?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: DURATION.base, ease: EASE_OUT, delay }}
      {...rest}
    />
  );
}
