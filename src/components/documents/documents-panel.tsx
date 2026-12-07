"use client";

import { useState } from "react";
import type { DocumentItem, DocumentType } from "@/lib/documents/rules";
import { cn } from "@/lib/utils";
import { DocumentList } from "./document-list";
import { DocumentUploader, type DocumentTarget } from "./document-uploader";

/**
 * Uploader + list that update instantly (no page refresh): the server returns the stored
 * document after its checks, and the list adds it. Server-side caches are still revalidated.
 */
export function DocumentsPanel({
  initial,
  target,
  types,
  defaultType,
  viewHref,
  deletable,
  canUpload,
  variant,
}: {
  initial: DocumentItem[];
  target: DocumentTarget;
  types: readonly DocumentType[];
  defaultType?: DocumentType;
  viewHref?: string;
  deletable: "all" | "onboarding" | "none";
  canUpload: boolean;
  /** "hr": list with the uploader beside it; "onboarding": uploader first, then the list. */
  variant: "hr" | "onboarding";
}) {
  const [items, setItems] = useState(initial);
  // A fresh server render (e.g. navigating back to the tab) replaces the local list.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setItems(initial);
  }

  const list = (
    <DocumentList
      items={items}
      target={target}
      viewHref={viewHref}
      deletable={deletable}
      emptyText={variant === "onboarding" ? null : undefined}
      onRemoved={(id) => setItems((xs) => xs.filter((x) => x.id !== id))}
    />
  );
  const uploader = canUpload ? (
    <DocumentUploader
      target={target}
      types={types}
      defaultType={defaultType}
      onUploaded={(d) => setItems((xs) => [d, ...xs.filter((x) => x.id !== d.id)])}
    />
  ) : null;

  if (variant === "onboarding") {
    return (
      <div className="grid grid-cols-1 gap-3">
        {uploader}
        {list}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3",
        canUpload && "md:grid-cols-[1fr_18rem] md:items-start",
      )}
    >
      <div className="grid grid-cols-1 gap-2">
        <h2 className="font-medium">Documents</h2>
        {list}
      </div>
      {uploader}
    </div>
  );
}
