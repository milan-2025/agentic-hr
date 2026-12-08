"use client";

import { CheckCircle2, Loader2, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  DOCUMENT_TYPE_INFO,
  MAX_UPLOAD_BYTES,
  type DocumentItem,
  type DocumentType,
} from "@/lib/documents/rules";
import { finishUploadAction, startUploadAction } from "@/server/actions/documents";
import { isAllowedType, prepareFile, putWithProgress } from "./prepare-file";

/** HR uploads for an employee (session) or the employee via their onboarding link (token). */
export type DocumentTarget =
  | { companySlug: string; employeeId: string }
  | { companySlug: string; self: true }
  | { token: string };

type Phase =
  { kind: "idle" } | { kind: "busy"; label: string; progress: number } | { kind: "done" };

export function DocumentUploader({
  target,
  types,
  defaultType,
  onUploaded,
}: {
  target: DocumentTarget;
  types: readonly DocumentType[];
  defaultType?: DocumentType;
  onUploaded: (doc: DocumentItem) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<DocumentType>(defaultType ?? types[0]!);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const hint = DOCUMENT_TYPE_INFO[type].hint;
  const busy = phase.kind === "busy";

  async function upload(original: File) {
    if (!isAllowedType(original.type)) {
      toast.error("Please choose a PDF, JPG, PNG or WebP file.");
      return;
    }
    try {
      setPhase({ kind: "busy", label: "Preparing…", progress: 0 });
      const file = await prepareFile(original);
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error("This file is bigger than 5 MB. Try a smaller scan or a photo.");
        return setPhase({ kind: "idle" });
      }
      const start = await startUploadAction({
        ...target,
        file: { type, fileName: file.name, contentType: file.type, size: file.size },
      });
      if (!start.ok) {
        toast.error(start.message);
        return setPhase({ kind: "idle" });
      }
      setPhase({ kind: "busy", label: "Uploading…", progress: 0 });
      await putWithProgress(start.upload.url, start.upload.headers, file, (p) =>
        setPhase({ kind: "busy", label: "Uploading…", progress: p }),
      );
      setPhase({ kind: "busy", label: "Checking…", progress: 1 });
      const done = await finishUploadAction({ ...target, documentId: start.documentId });
      if (!done.ok) {
        toast.error(done.message);
        return setPhase({ kind: "idle" });
      }
      toast.success(`${DOCUMENT_TYPE_INFO[type].label} uploaded`);
      setPhase({ kind: "done" });
      onUploaded(done.document);
      setTimeout(() => setPhase({ kind: "idle" }), 1800);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed. Please try again.");
      setPhase({ kind: "idle" });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="grid gap-3 rounded-2xl border bg-card p-4">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-type`}>Document type</Label>
        <NativeSelect
          id={`${id}-type`}
          value={type}
          disabled={busy}
          onChange={(e) => setType(e.target.value as DocumentType)}
        >
          {types.map((t) => (
            <option key={t} value={t}>
              {DOCUMENT_TYPE_INFO[t].label}
            </option>
          ))}
        </NativeSelect>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>

      <label
        htmlFor={`${id}-file`}
        aria-disabled={busy}
        className="relative grid min-h-28 cursor-pointer place-items-center gap-1 overflow-hidden rounded-xl border border-dashed p-4 text-center text-sm transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:bg-accent/50 aria-disabled:cursor-wait"
      >
        {phase.kind === "busy" ? (
          <>
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
            <span className="font-medium">{phase.label}</span>
            <span
              className="absolute inset-x-0 bottom-0 h-1 origin-left bg-primary transition-transform duration-150"
              style={{ transform: `scaleX(${phase.progress})` }}
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(phase.progress * 100)}
            />
          </>
        ) : phase.kind === "done" ? (
          <>
            <CheckCircle2 className="size-6 text-primary" />
            <span className="font-medium">Uploaded</span>
          </>
        ) : (
          <>
            <Upload className="size-5 text-muted-foreground" />
            <span className="font-medium">Choose a file or take a photo</span>
            <span className="text-xs text-muted-foreground">
              PDF, JPG, PNG or WebP · up to 5 MB
            </span>
          </>
        )}
        <input
          ref={inputRef}
          id={`${id}-file`}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
      </label>
    </div>
  );
}
