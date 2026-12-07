"use client";

import { useActionState, useState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import {
  EMPLOYEE_STATUS_LABELS,
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  type EmployeeStatus,
} from "@/lib/employees/constants";
import { createEmployeeAction, updateEmployeeJobAction } from "@/server/actions/employees";
import { idleState } from "@/server/actions/types";
import type { EmployeeProfile, OrgOption, OrgOptions } from "@/server/services/employee-queries";
import { FormActions, FormSection, SelectField } from "./form-layout";
import { ActionForm } from "@/components/shared/action-form";

function OrgSelect({
  label,
  name,
  options,
  value,
  errors,
}: {
  label: string;
  name: string;
  options: OrgOption[];
  value: string | undefined;
  errors?: string[];
}) {
  // Archived items are only offered if this employee already has one.
  const visible = options.filter((o) => !o.archived || o.id === value);
  return (
    <SelectField label={label} name={name} defaultValue={value ?? ""} errors={errors}>
      <option value="">Not set</option>
      {visible.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {o.archived ? " (archived)" : ""}
        </option>
      ))}
    </SelectField>
  );
}

export function EmployeeJobForm({
  companySlug,
  employee,
  options,
  managers,
  codeHint,
  cancelHref,
}: {
  companySlug: string;
  /** Omit to create a new employee. */
  employee?: EmployeeProfile;
  options: OrgOptions;
  managers: { id: string; label: string }[];
  codeHint: string;
  cancelHref: string;
}) {
  const [state, action] = useActionState(
    employee ? updateEmployeeJobAction : createEmployeeAction,
    idleState,
  );
  const [status, setStatus] = useState<EmployeeStatus>(employee?.status ?? "active");
  const e = state.fieldErrors ?? {};

  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="companySlug" value={companySlug} />
      {employee ? <input type="hidden" name="employeeId" value={employee.id} /> : null}

      <FormSection title="Basic details">
        <FormField
          label="First name"
          name="firstName"
          defaultValue={employee?.firstName}
          autoComplete="off"
          required
          errors={e.firstName}
        />
        <FormField
          label="Last name"
          name="lastName"
          defaultValue={employee?.lastName}
          autoComplete="off"
          errors={e.lastName}
        />
        <FormField
          label="Mobile number"
          name="phone"
          type="tel"
          inputMode="tel"
          defaultValue={employee?.phone ?? ""}
          placeholder="98765 43210"
          errors={e.phone}
        />
        <FormField
          label="Work email (optional)"
          name="workEmail"
          type="email"
          inputMode="email"
          defaultValue={employee?.workEmail ?? ""}
          errors={e.workEmail}
        />
      </FormSection>

      <FormSection title="Job">
        <FormField
          label="Employee code"
          name="employeeCode"
          defaultValue={employee?.employeeCode ?? ""}
          placeholder={codeHint}
          hint={employee ? undefined : `Leave blank to use the next number (${codeHint}).`}
          className="uppercase"
          errors={e.employeeCode}
        />
        <FormField
          label="Joining date"
          name="dateOfJoining"
          type="date"
          defaultValue={employee?.dateOfJoining}
          required
          errors={e.dateOfJoining}
        />
        <OrgSelect
          label="Branch"
          name="branchId"
          options={options.branches}
          value={employee?.branch?.id}
          errors={e.branchId}
        />
        <OrgSelect
          label="Department"
          name="departmentId"
          options={options.departments}
          value={employee?.department?.id}
          errors={e.departmentId}
        />
        <OrgSelect
          label="Designation"
          name="designationId"
          options={options.designations}
          value={employee?.designation?.id}
          errors={e.designationId}
        />
        <SelectField
          label="Reports to"
          name="managerId"
          defaultValue={employee?.manager?.id ?? ""}
          errors={e.managerId}
        >
          <option value="">Nobody</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Employment type"
          name="employmentType"
          defaultValue={employee?.employmentType ?? "full_time"}
          errors={e.employmentType}
        >
          {EMPLOYMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EMPLOYMENT_TYPE_LABELS[t]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Status"
          name="status"
          value={status}
          onChange={(ev) => setStatus(ev.target.value as EmployeeStatus)}
          errors={e.status}
        >
          {EMPLOYEE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {EMPLOYEE_STATUS_LABELS[s]}
            </option>
          ))}
        </SelectField>
        {status === "exited" || status === "notice" || employee?.dateOfLeaving ? (
          <FormField
            label="Last working day"
            name="dateOfLeaving"
            type="date"
            defaultValue={employee?.dateOfLeaving ?? ""}
            hint={status === "notice" ? "Expected last day, if known." : undefined}
            errors={e.dateOfLeaving}
          />
        ) : null}
      </FormSection>

      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />
      <FormActions
        cancelHref={cancelHref}
        submitLabel={employee ? "Save changes" : "Add employee"}
      />
    </ActionForm>
  );
}
