import { UserRoundX } from "lucide-react";

/** Shown in /me when the login has no employee record (e.g. an owner who isn't on payroll). */
export function NotLinked({ companyName }: { companyName: string }) {
  return (
    <div className="mx-auto grid w-full max-w-md place-items-center gap-3 rounded-2xl border border-dashed p-8 text-center">
      <UserRoundX className="size-8 text-muted-foreground" />
      <h1 className="text-lg font-semibold">No employee record yet</h1>
      <p className="text-sm text-muted-foreground">
        Your login isn&apos;t linked to an employee at {companyName}, so there are no payslips or
        details to show. If you&apos;re on the payroll, ask HR to link your account.
      </p>
    </div>
  );
}
