import type { ComponentProps, CSSProperties } from "react";
import { cn } from "@/lib/utils";

type FadeInProps = ComponentProps<"div"> & {
  /** Seconds to wait before starting. */
  delay?: number;
  /** Vertical offset (px) to slide in from. */
  y?: number;
};

/**
 * Fade + slight slide up on first paint. Pure CSS (no JS needed), so content is never stuck
 * invisible while a slow phone downloads JavaScript. Transform/opacity only.
 * For scroll-triggered reveals use <FadeInView>.
 */
export function FadeIn({ delay = 0, y = 8, className, style, ...rest }: FadeInProps) {
  return (
    <div
      className={cn("ahr-fade-up", className)}
      style={{ "--ahr-delay": `${delay}s`, "--ahr-y": `${y}px`, ...style } as CSSProperties}
      {...rest}
    />
  );
}
