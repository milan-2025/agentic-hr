"use client";

import { Check, Copy, MessageCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** A freshly created link HR can copy or send on WhatsApp (many staff don't read email). */
export function ShareLinkBox({
  url,
  intro,
  phone,
  whatsappText,
}: {
  url: string;
  intro: string;
  phone: string | null;
  whatsappText: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it manually.");
    }
  }

  const whatsapp = `https://wa.me/${phone ? `91${phone}` : ""}?text=${encodeURIComponent(whatsappText)}`;

  return (
    <div className="grid gap-2 rounded-xl border bg-background p-3">
      <p className="text-xs text-muted-foreground">{intro}</p>
      <code className="block truncate rounded-lg bg-muted px-2 py-1.5 text-xs">{url}</code>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
        </Button>
        <Button type="button" variant="outline" asChild>
          <a href={whatsapp} target="_blank" rel="noopener noreferrer">
            <MessageCircle /> WhatsApp
          </a>
        </Button>
      </div>
    </div>
  );
}
