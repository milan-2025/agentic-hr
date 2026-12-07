"use client";

import { FileImage, FileText, Loader2, Trash2 } from "lucide-react";
import { useState, useTransition, type CSSProperties } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DOCUMENT_TYPE_INFO, formatBytes, type DocumentItem } from "@/lib/documents/rules";
import { deleteDocumentAction } from "@/server/actions/documents";
import type { DocumentTarget } from "./document-uploader";

export function DocumentList({
  items,
  target,
  viewHref,
  deletable,
  emptyText = "No documents yet.",
  onRemoved,
}: {
  items: DocumentItem[];
  target: DocumentTarget;
  /** Base URL to open a document (HR only); the employee's onboarding page has none. */
  viewHref?: string;
  /** Which documents show a remove button: all, only the employee's own uploads, or none. */
  deletable: "all" | "onboarding" | "none";
  /** null hides the empty state (e.g. right under an uploader). */
  emptyText?: string | null;
  onRemoved: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [, start] = useTransition();

  function remove(item: DocumentItem) {
    if (!confirm(`Remove “${item.fileName}”? This can't be undone.`)) return;
    setDeleting(item.id);
    start(async () => {
      const res = await deleteDocumentAction({ ...target, documentId: item.id });
      if (!res.ok) toast.error(res.message);
      else {
        toast.success("Document removed");
        onRemoved(item.id);
      }
      setDeleting(null);
    });
  }

  if (items.length === 0) {
    if (emptyText === null) return null;
    return (
      <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        {emptyText}
      </p>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-2">
      {items.map((d, i) => {
        const Icon = d.contentType === "application/pdf" ? FileText : FileImage;
        const body = (
          <>
            <Icon className="size-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {DOCUMENT_TYPE_INFO[d.type].label}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {d.fileName} · {formatBytes(d.size)}
                {d.uploadedAt ? ` · ${d.uploadedAt}` : ""}
                {d.source === "onboarding" ? " · by employee" : ""}
              </span>
            </span>
          </>
        );
        return (
          <li
            key={d.id}
            className="ahr-fade-up ahr-stagger-item flex min-w-0 items-center gap-1 rounded-2xl border bg-card pr-1"
            style={{ "--ahr-i": Math.min(i, 8) } as CSSProperties}
          >
            {viewHref ? (
              <a
                href={`${viewHref}/${d.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 hover:bg-accent/50"
              >
                {body}
              </a>
            ) : (
              <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3">{body}</div>
            )}
            {deletable === "all" || (deletable === "onboarding" && d.source === "onboarding") ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label={`Remove ${d.fileName}`}
                disabled={deleting === d.id}
                onClick={() => remove(d)}
              >
                {deleting === d.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
