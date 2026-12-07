"use client";

import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/** Animated success/error banner for forms. */
export function FormMessage({
  status,
  message,
  className,
}: {
  status: "idle" | "success" | "error";
  message?: string;
  className?: string;
}) {
  const show = status !== "idle" && Boolean(message);
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div
          key={`${status}-${message}`}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role={status === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm",
            status === "error"
              ? "border-negative/30 bg-negative/10 text-negative"
              : "border-positive/30 bg-positive/10 text-foreground",
            className,
          )}
        >
          {status === "error" ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
          ) : (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-positive" />
          )}
          <span>{message}</span>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
