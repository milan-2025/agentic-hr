"use client";

import { motion, type HTMLMotionProps, type Variants } from "motion/react";
import { DURATION, EASE_OUT } from "./tokens";

const container: Variants = {
  hidden: {},
  show: (stagger: number) => ({ transition: { staggerChildren: stagger, delayChildren: 0.04 } }),
};

const item: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT } },
};

type StaggerProps = HTMLMotionProps<"div"> & {
  /** Seconds between each child (default 0.05). */
  stagger?: number;
};

/** Staggered reveal for lists and card grids. Children should be <StaggerItem>. */
export function Stagger({ stagger = 0.05, children, ...rest }: StaggerProps) {
  return (
    <motion.div variants={container} custom={stagger} initial="hidden" animate="show" {...rest}>
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, ...rest }: HTMLMotionProps<"div">) {
  return (
    <motion.div variants={item} {...rest}>
      {children}
    </motion.div>
  );
}
