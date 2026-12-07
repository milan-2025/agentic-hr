"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EMPLOYEE_STATUS_LABELS, EMPLOYEE_STATUSES } from "@/lib/employees/constants";
import type { OrgOptions } from "@/server/services/employee-queries";

const FILTER_KEYS = ["branch", "department", "designation", "status"] as const;

/**
 * Search + filters kept in the URL (shareable, back-button friendly). Typing is debounced
 * so a slow phone doesn't fire a request per keystroke.
 */
export function DirectoryFilters({ options }: { options: OrgOptions }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Uncontrolled on purpose: whatever was typed before hydration is still in the box.
  const inputRef = useRef<HTMLInputElement>(null);

  function push(next: Record<string, string>) {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    sp.delete("page");
    start(() => router.replace(`${pathname}${sp.size ? `?${sp}` : ""}`, { scroll: false }));
  }

  function onSearch(value: string) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => push({ q: value.trim() }), 300);
  }

  useEffect(() => {
    // Typed on a slow phone before the page was interactive? Run that search now.
    const typed = inputRef.current?.value.trim() ?? "";
    if (typed !== (params.get("q") ?? "")) onSearch(typed);
    return () => clearTimeout(timer.current);
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = FILTER_KEYS.some((k) => params.get(k)) || Boolean(params.get("q"));
  const select = (
    key: (typeof FILTER_KEYS)[number],
    label: string,
    items: { id: string; name: string; archived: boolean }[],
  ) => (
    <NativeSelect
      aria-label={label}
      value={params.get(key) ?? ""}
      onChange={(e) => push({ [key]: e.target.value })}
    >
      <option value="">{label}</option>
      {items.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {o.archived ? " (archived)" : ""}
        </option>
      ))}
    </NativeSelect>
  );

  return (
    <div className="grid gap-2" aria-busy={pending}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          ref={inputRef}
          defaultValue={params.get("q") ?? ""}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search name, code, phone or email"
          aria-label="Search employees"
          className="pl-9"
        />
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {select("branch", "Branch", options.branches)}
        {select("department", "Department", options.departments)}
        {select("designation", "Designation", options.designations)}
        <NativeSelect
          aria-label="Status"
          value={params.get("status") ?? ""}
          onChange={(e) => push({ status: e.target.value })}
        >
          <option value="">Current staff</option>
          {EMPLOYEE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {EMPLOYEE_STATUS_LABELS[s]}
            </option>
          ))}
          <option value="all">Everyone, incl. exited</option>
        </NativeSelect>
      </div>
      {active ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (inputRef.current) inputRef.current.value = "";
              start(() => router.replace(pathname, { scroll: false }));
            }}
          >
            <X /> Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
