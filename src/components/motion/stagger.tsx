import {
  Children,
  cloneElement,
  isValidElement,
  type ComponentProps,
  type CSSProperties,
  type ReactElement,
} from "react";
import { cn } from "@/lib/utils";

type StaggerProps = ComponentProps<"div"> & {
  /** Seconds between each child (default 0.05). */
  stagger?: number;
};

/**
 * Staggered reveal for lists and card grids. Children should be <StaggerItem>.
 * Pure CSS, so it works before hydration; each item gets its index as a CSS variable.
 */
export function Stagger({ stagger = 0.05, children, style, ...rest }: StaggerProps) {
  let i = 0;
  return (
    <div style={{ "--ahr-stagger": `${stagger}s`, ...style } as CSSProperties} {...rest}>
      {Children.map(children, (child) => {
        if (!isValidElement(child)) return child;
        const el = child as ReactElement<{ style?: CSSProperties }>;
        return cloneElement(el, {
          style: { "--ahr-i": i++, ...el.props.style } as CSSProperties,
        });
      })}
    </div>
  );
}

export function StaggerItem({ className, ...rest }: ComponentProps<"div">) {
  return <div className={cn("ahr-fade-up ahr-stagger-item", className)} {...rest} />;
}
