"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hoursToMinutes, weeklyOffsFromForm } from "@/lib/attendance/forms";
import { parseCoordinates } from "@/lib/attendance/geo";
import {
  attendanceSettingsSchema,
  branchGeoInputSchema,
  holidayInputSchema,
  shiftInputSchema,
  workSetupSchema,
} from "@/lib/attendance/schema";
import {
  addNationalHolidays,
  deleteHoliday,
  saveAttendanceSettings,
  saveHoliday,
  saveShift,
  setBranchLocation,
  setDefaultShift,
  setShiftArchived,
  updateEmployeeWorkSetup,
} from "@/server/services/attendance-setup";
import { memberAction } from "./guard";
import { errorState, fieldErrorState, formObject, type ActionState } from "./types";

const setupPath = (slug: string) => `/${slug}/settings/attendance`;
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const optionalId = objectId.optional().or(z.literal("").transform(() => undefined));
const checked = (v: unknown) => v === "on" || v === "true";

export async function saveShiftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const id = optionalId.safeParse(data.id);
    if (!id.success) return errorState("Something went wrong. Please reload.");
    const parsed = shiftInputSchema.safeParse({
      name: data.name,
      startTime: data.startTime,
      endTime: data.endTime,
      graceMinutes: data.graceMinutes,
      fullDayMinutes: hoursToMinutes(data.fullDayHours),
      halfDayMinutes: hoursToMinutes(data.halfDayHours),
      weeklyOffs: weeklyOffsFromForm(data),
    });
    if (!parsed.success) {
      // The form shows hours; map minute fields back to their inputs.
      const err = fieldErrorState(parsed.error);
      const f = err.fieldErrors ?? {};
      return {
        ...err,
        fieldErrors: { ...f, fullDayHours: f.fullDayMinutes, halfDayHours: f.halfDayMinutes },
      };
    }
    await saveShift(ctx, parsed.data, id.data);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: id.data ? "Shift updated." : "Shift added." };
  });
}

export async function setDefaultShiftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const id = objectId.safeParse(data.id);
    if (!id.success) return errorState("Shift not found.");
    await setDefaultShift(ctx, id.data);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: "Default shift changed." };
  });
}

export async function archiveShiftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const id = objectId.safeParse(data.id);
    if (!id.success) return errorState("Shift not found.");
    const archived = data.archived === "true";
    await setShiftArchived(ctx, id.data, archived);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: archived ? "Shift archived." : "Shift restored." };
  });
}

export async function saveHolidayAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const id = optionalId.safeParse(data.id);
    if (!id.success) return errorState("Something went wrong. Please reload.");
    const parsed = holidayInputSchema.safeParse({
      date: data.date,
      name: data.name,
      optional: checked(data.optional),
      branchIds: data.scope === "some" ? formData.getAll("branchIds") : [],
    });
    if (!parsed.success) return fieldErrorState(parsed.error);
    if (data.scope === "some" && parsed.data.branchIds.length === 0) {
      return {
        status: "error",
        message: "Pick at least one branch.",
        fieldErrors: { branchIds: ["Pick at least one branch"] },
      };
    }
    await saveHoliday(ctx, parsed.data, id.data);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: id.data ? "Holiday updated." : "Holiday added." };
  });
}

export async function deleteHolidayAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const id = objectId.safeParse(data.id);
    if (!id.success) return errorState("Holiday not found.");
    await deleteHoliday(ctx, id.data);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: "Holiday removed." };
  });
}

export async function addNationalHolidaysAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const year = z.coerce.number().int().min(2020).max(2100).safeParse(data.year);
    if (!year.success) return errorState("Pick a year.");
    const added = await addNationalHolidays(ctx, year.data);
    revalidatePath(setupPath(ctx.companySlug));
    return {
      status: "success",
      message: added
        ? `Added ${added} national holiday${added === 1 ? "" : "s"}.`
        : "The national holidays are already on the list.",
    };
  });
}

export async function saveAttendanceSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const parsed = attendanceSettingsSchema.safeParse({
      paidDaysBasis: data.paidDaysBasis,
      lateMarks: { enabled: checked(data.lateMarksEnabled), perHalfDay: data.lateMarksPerHalfDay },
      sandwichRule: checked(data.sandwichRule),
      wfhLimitPerMonth: data.wfhLimitPerMonth,
      optionalHolidayQuota: data.optionalHolidayQuota,
      timesheets: {
        mode: data.timesheetMode,
        categories: String(data.timesheetCategories ?? "")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      },
    });
    if (!parsed.success) return fieldErrorState(parsed.error);
    await saveAttendanceSettings(ctx, parsed.data);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: "Attendance rules saved." };
  });
}

/** Location from "Use my current location" (lat/lng) or a pasted link / "lat, lng". */
export async function saveBranchLocationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const branchId = objectId.safeParse(data.branchId);
    if (!branchId.success) return errorState("Branch not found.");
    if (data.clear === "true") {
      await setBranchLocation(ctx, branchId.data, null);
      revalidatePath(setupPath(ctx.companySlug));
      return { status: "success", message: "Office location removed." };
    }
    const fromText = data.place ? parseCoordinates(data.place) : null;
    if (data.place && !fromText) {
      return {
        status: "error",
        message: "Couldn't read a location from that.",
        fieldErrors: {
          place: [
            "Paste coordinates like 30.9010, 75.8573, or a full Google Maps link (short maps.app.goo.gl links don't include the location).",
          ],
        },
      };
    }
    const parsed = branchGeoInputSchema.safeParse({
      lat: fromText?.lat ?? data.lat,
      lng: fromText?.lng ?? data.lng,
      radiusM: data.radiusM,
      mode: data.mode,
    });
    if (!parsed.success) {
      const err = fieldErrorState(parsed.error);
      const f = err.fieldErrors ?? {};
      if (f.lat || f.lng) {
        return {
          ...err,
          message: "Set the location first.",
          fieldErrors: {
            ...f,
            place: ["Use your current location, or paste one (must be in India)."],
          },
        };
      }
      return err;
    }
    await setBranchLocation(ctx, branchId.data, parsed.data);
    revalidatePath(setupPath(ctx.companySlug));
    return { status: "success", message: "Office location saved." };
  });
}

/** HR: an employee's work mode, WFH weekdays and shift. */
export async function saveWorkSetupAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "employees:write", async (ctx) => {
    const employeeId = objectId.safeParse(data.employeeId);
    if (!employeeId.success) return errorState("Employee not found.");
    const parsed = workSetupSchema.safeParse({
      workMode: data.workMode,
      wfhDays: formData.getAll("wfhDays").map(Number),
      shiftId: data.shiftId,
      biometricId: data.biometricId,
    });
    if (!parsed.success) return fieldErrorState(parsed.error);
    await updateEmployeeWorkSetup(ctx, employeeId.data, parsed.data);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    redirect(`/${ctx.companySlug}/employees/${employeeId.data}`);
  });
}
