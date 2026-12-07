"use client";

import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { useActionState } from "react";
import { toast } from "sonner";
import { Stagger, StaggerItem } from "@/components/motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { INDIAN_STATES, type StateCode } from "@/lib/india/states";
import { ORG_KIND_LABELS, type OrgKind } from "@/lib/org/schema";
import { archiveOrgItemAction } from "@/server/actions/org";
import { idleState, type ActionState } from "@/server/actions/types";
import type { BranchRow, DepartmentRow, DesignationRow, OrgData } from "@/server/services/org";
import { OrgItemDialog } from "./org-item-dialog";

type Row = BranchRow | DepartmentRow | DesignationRow;

function ArchiveButton({
  companySlug,
  kind,
  item,
}: {
  companySlug: string;
  kind: OrgKind;
  item: Row;
}) {
  // Toast from the action itself: on success this row moves lists and unmounts, so an
  // effect-based toast (useActionToast) would never fire.
  const [, action, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await archiveOrgItemAction(prev, fd);
    if (res.message) (res.status === "success" ? toast.success : toast.error)(res.message);
    return res;
  }, idleState);
  const label = item.archived ? `Restore ${item.name}` : `Archive ${item.name}`;
  return (
    <form action={action}>
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="archived" value={String(!item.archived)} />
      <Button
        type="submit"
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        disabled={pending}
      >
        {item.archived ? <ArchiveRestore /> : <Archive />}
      </Button>
    </form>
  );
}

function details(kind: OrgKind, item: Row): string[] {
  const out: string[] = [];
  if (kind === "branch") {
    const b = item as BranchRow;
    out.push([b.city, INDIAN_STATES[b.state]].filter(Boolean).join(", "));
    if (b.code) out.push(b.code);
  }
  out.push(`${item.employeeCount} ${item.employeeCount === 1 ? "person" : "people"}`);
  return out;
}

function ItemRow({
  companySlug,
  kind,
  item,
  canEdit,
  defaultState,
}: {
  companySlug: string;
  kind: OrgKind;
  item: Row;
  canEdit: boolean;
  defaultState: StateCode;
}) {
  return (
    <div className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-3 pl-4">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span className="truncate">{item.name}</span>
          {kind === "branch" && (item as BranchRow).isHeadOffice ? (
            <Badge variant="secondary">Head office</Badge>
          ) : null}
          {kind === "designation" && (item as DesignationRow).isSalesRole ? (
            <Badge variant="outline" className="border-positive/40 text-positive">
              Sales
            </Badge>
          ) : null}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {details(kind, item).join(" · ")}
        </p>
      </div>
      {canEdit ? (
        <div className="flex shrink-0 items-center">
          {!item.archived ? (
            <OrgItemDialog
              companySlug={companySlug}
              kind={kind}
              item={item}
              defaultState={defaultState}
              trigger={
                <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} title="Edit">
                  <Pencil />
                </Button>
              }
            />
          ) : null}
          <ArchiveButton companySlug={companySlug} kind={kind} item={item} />
        </div>
      ) : null}
    </div>
  );
}

const EMPTY: Record<OrgKind, string> = {
  branch: "No branches yet. Add your showrooms and offices.",
  department: "No departments yet. Most dealerships start with Sales, Service and Accounts.",
  designation: "No designations yet. Add job titles like Sales Executive or Showroom Manager.",
};

function KindPanel({
  companySlug,
  kind,
  items,
  canEdit,
  defaultState,
}: {
  companySlug: string;
  kind: OrgKind;
  items: Row[];
  canEdit: boolean;
  defaultState: StateCode;
}) {
  const active = items.filter((i) => !i.archived);
  const archived = items.filter((i) => i.archived);
  const label = ORG_KIND_LABELS[kind].one.toLowerCase();
  return (
    <div className="grid gap-3">
      {canEdit ? (
        <div className="flex justify-end">
          <OrgItemDialog
            companySlug={companySlug}
            kind={kind}
            defaultState={defaultState}
            trigger={
              <Button>
                <Plus /> Add {label}
              </Button>
            }
          />
        </div>
      ) : null}
      {active.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {EMPTY[kind]}
        </p>
      ) : (
        <Stagger className="grid gap-2">
          {active.map((item) => (
            <StaggerItem key={item.id}>
              <ItemRow
                companySlug={companySlug}
                kind={kind}
                item={item}
                canEdit={canEdit}
                defaultState={defaultState}
              />
            </StaggerItem>
          ))}
        </Stagger>
      )}
      {archived.length > 0 ? (
        <details className="group mt-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground hover:text-foreground">
            Archived · <span className="num ml-1">{archived.length}</span>
          </summary>
          <p className="mb-2 text-xs text-muted-foreground">
            Hidden from pick lists. People already assigned keep it.
          </p>
          <div className="grid gap-2 opacity-70">
            {archived.map((item) => (
              <ItemRow
                key={item.id}
                companySlug={companySlug}
                kind={kind}
                item={item}
                canEdit={canEdit}
                defaultState={defaultState}
              />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

export function OrgManager({
  companySlug,
  data,
  canEdit,
  defaultState,
}: {
  companySlug: string;
  data: OrgData;
  canEdit: boolean;
  defaultState: StateCode;
}) {
  const lists: Record<OrgKind, Row[]> = {
    branch: data.branches,
    department: data.departments,
    designation: data.designations,
  };
  const kinds: OrgKind[] = ["branch", "department", "designation"];
  return (
    <Tabs defaultValue="branch" className="gap-4">
      <TabsList className="grid w-full grid-cols-3 group-data-horizontal/tabs:h-11 sm:inline-flex sm:w-fit sm:group-data-horizontal/tabs:h-9">
        {kinds.map((k) => (
          <TabsTrigger key={k} value={k} className="min-w-0 px-1.5 text-[13px] sm:px-3 sm:text-sm">
            {ORG_KIND_LABELS[k].many}
            <span className="num ml-1.5 hidden text-xs text-muted-foreground sm:inline">
              {lists[k].filter((i) => !i.archived).length}
            </span>
          </TabsTrigger>
        ))}
      </TabsList>
      {kinds.map((k) => (
        <TabsContent key={k} value={k}>
          <KindPanel
            companySlug={companySlug}
            kind={k}
            items={lists[k]}
            canEdit={canEdit}
            defaultState={defaultState}
          />
        </TabsContent>
      ))}
    </Tabs>
  );
}
