import { Badge } from "@/components/ui/badge";
import { EMPLOYEE_STATUS_LABELS, type EmployeeStatus } from "@/lib/employees/constants";
import { cn } from "@/lib/utils";

const STYLES: Record<EmployeeStatus, string> = {
  active: "border-positive/40 text-positive",
  onboarding: "border-review/50 text-review",
  notice: "border-negative/40 text-negative",
  exited: "text-muted-foreground",
};

export function EmployeeStatusBadge({
  status,
  className,
}: {
  status: EmployeeStatus;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(STYLES[status], className)}>
      {EMPLOYEE_STATUS_LABELS[status]}
    </Badge>
  );
}
