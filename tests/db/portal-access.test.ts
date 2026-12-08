import type { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditLog, Employee, Invite, Membership, User } from "@/lib/db/models";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64");
});

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    sent.push(m);
  },
}));

const company = await import("@/server/services/company");
const members = await import("@/server/services/members");
const emp = await import("@/server/services/employees");
const portal = await import("@/server/services/portal-access");
const q = await import("@/server/services/employee-queries");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;
let owner: TenantContext;

async function user(email: string) {
  const u = await User.create({ email, name: email.split("@")[0], emailVerifiedAt: new Date() });
  return { id: u._id as Types.ObjectId, email: u.email };
}

const tokenOf = (url: string) => url.split("/invite/")[1]!;

/** Personal email is saved through the personal-details section, not on create. */
async function setPersonalEmail(employeeId: string, personalEmail: string) {
  await Employee.updateOne(
    { companyId: owner.companyId, _id: employeeId },
    { $set: { personalEmail } },
  );
}

beforeEach(async () => {
  sent.length = 0;
  const o = await user("owner@sharma.in");
  await company.createCompany(o, { name: "Sharma Motors", slug: "sharma-motors", state: "PB" });
  const m = await Membership.findOne({ userId: o.id }).setOptions({ skipTenantGuard: true });
  owner = {
    companyId: m!.companyId,
    companySlug: "sharma-motors",
    companyName: "Sharma Motors",
    userId: o.id,
    role: "owner",
  };
});

async function aman(extra: Record<string, unknown> = {}) {
  return emp.createEmployee(owner, {
    ...job,
    firstName: "Aman",
    lastName: "Gill",
    workEmail: "aman@sharma.in",
    ...extra,
  });
}

describe("portal invite → signup → linked login", () => {
  it("HR invites; the employee accepts and lands on their own record", async () => {
    const e = await aman();
    expect(await portal.portalAccessStatus(owner, e.id)).toEqual({
      state: "not_invited",
      emails: ["aman@sharma.in"],
    });

    const r = await portal.inviteEmployeeToPortal(owner, e.id);
    expect(r).toMatchObject({ result: "invited", email: "aman@sharma.in" });
    expect(sent.map((m) => m.to)).toEqual(["aman@sharma.in"]);
    expect(sent[0]!.subject).toContain("set up your AgenticHR login");
    expect(await portal.portalAccessStatus(owner, e.id)).toMatchObject({
      state: "invited",
      email: "aman@sharma.in",
      expired: false,
    });

    // Aman signs up with that email and accepts.
    const u = await user("aman@sharma.in");
    await members.acceptInvite(u, tokenOf((r as { url: string }).url));

    const m = await scoped(owner).findOne(Membership, { userId: u.id }).lean();
    expect(m).toMatchObject({ role: "employee", status: "active" });
    const me = await q.getMyProfile({ ...owner, userId: u.id, role: "employee" });
    expect(me).toMatchObject({ id: e.id, access: "self" });
    expect(await portal.portalAccessStatus(owner, e.id)).toMatchObject({
      state: "active",
      email: "aman@sharma.in",
      role: "employee",
    });
    const actions = (await scoped(owner).find(AuditLog, { entityId: e.id }).lean()).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining(["employee.portal_invited", "employee.login_linked"]),
    );
  });

  it("a new invite replaces the old one (the old link stops working)", async () => {
    const e = await aman();
    const first = await portal.inviteEmployeeToPortal(owner, e.id);
    const second = await portal.inviteEmployeeToPortal(owner, e.id);
    const u = await user("aman@sharma.in");
    await expect(members.acceptInvite(u, tokenOf((first as { url: string }).url))).rejects.toThrow(
      DomainError,
    );
    await members.acceptInvite(u, tokenOf((second as { url: string }).url));
    expect((await Employee.findById(e.id).setOptions({ skipTenantGuard: true }))!.userId).toEqual(
      u.id,
    );
  });

  it("HR may pick the personal email when both are saved; anything else is refused", async () => {
    const e = await aman();
    await setPersonalEmail(e.id, "aman.gill@gmail.com");
    await expect(
      portal.inviteEmployeeToPortal(owner, e.id, { email: "someone@else.in" }),
    ).rejects.toMatchObject({ field: "email" });
    const r = await portal.inviteEmployeeToPortal(owner, e.id, { email: "aman.gill@gmail.com" });
    expect(r.email).toBe("aman.gill@gmail.com");
  });

  it("links straight away when the email is already a member (e.g. a manager), keeping their role", async () => {
    const mgr = await user("anjali@sharma.in");
    const t = await members.inviteMember(owner, { email: "anjali@sharma.in", role: "manager" });
    await members.acceptInvite(mgr, t);
    const e = await emp.createEmployee(owner, {
      ...job,
      firstName: "Anjali",
      workEmail: "anjali@sharma.in",
    });

    expect(await portal.inviteEmployeeToPortal(owner, e.id)).toEqual({
      result: "linked",
      email: "anjali@sharma.in",
    });
    expect(sent.filter((m) => m.subject.includes("login"))).toHaveLength(0);
    const m = await scoped(owner).findOne(Membership, { userId: mgr.id }).lean();
    expect(m!.role).toBe("manager");
    expect(await portal.portalAccessStatus(owner, e.id)).toMatchObject({
      state: "active",
      role: "manager",
    });
  });

  it("one login can't be linked to two employee records", async () => {
    const a = await aman();
    const r = await portal.inviteEmployeeToPortal(owner, a.id);
    const u = await user("aman@sharma.in");
    await members.acceptInvite(u, tokenOf((r as { url: string }).url));

    // A duplicate record with the same email can't take over Aman's login.
    const dup = await emp.createEmployee(owner, {
      ...job,
      firstName: "Aman",
      lastName: "Duplicate",
      workEmail: "aman@sharma.in",
    });
    await expect(portal.inviteEmployeeToPortal(owner, dup.id)).rejects.toThrow(
      "already the login of Aman Gill",
    );
  });

  it("if the record was linked meanwhile, accepting fails and the invite isn't used up", async () => {
    const e = await aman();
    const r = await portal.inviteEmployeeToPortal(owner, e.id);
    const someone = await user("other@sharma.in");
    await Employee.updateOne(
      { companyId: owner.companyId, _id: e.id },
      { $set: { userId: someone.id } },
    );
    const u = await user("aman@sharma.in");
    await expect(members.acceptInvite(u, tokenOf((r as { url: string }).url))).rejects.toThrow(
      "already has a login",
    );
    // Rolled back: no membership created, invite still open.
    expect(await scoped(owner).findOne(Membership, { userId: u.id })).toBeNull();
    const inv = await scoped(owner).findOne(Invite, { employeeId: e.id }).lean();
    expect(inv!.acceptedAt).toBeNull();
  });

  it("refuses people who have left, or who have no email", async () => {
    const left = await aman({ status: "exited", dateOfLeaving: "2026-10-31" });
    expect(await portal.portalAccessStatus(owner, left.id)).toEqual({ state: "exited" });
    await expect(portal.inviteEmployeeToPortal(owner, left.id)).rejects.toThrow("has left");

    const noEmail = await emp.createEmployee(owner, { ...job, firstName: "Rohit" });
    expect(await portal.portalAccessStatus(owner, noEmail.id)).toEqual({ state: "no_email" });
    await expect(portal.inviteEmployeeToPortal(owner, noEmail.id)).rejects.toThrow(
      "Add a work or personal email",
    );
  });

  it("only HR-side roles can invite", async () => {
    const e = await aman();
    for (const role of ["employee", "manager", "payroll_admin"] as const) {
      await expect(portal.inviteEmployeeToPortal({ ...owner, role }, e.id)).rejects.toThrow(
        ForbiddenError,
      );
    }
    await expect(
      portal.inviteEmployeeToPortal({ ...owner, role: "hr_admin" }, e.id),
    ).resolves.toMatchObject({ result: "invited" });
  });
});

describe("cancel, switch off, invite again", () => {
  it("cancelling makes the link useless", async () => {
    const e = await aman();
    const r = await portal.inviteEmployeeToPortal(owner, e.id);
    await portal.cancelPortalInvite(owner, e.id);
    expect((await portal.portalAccessStatus(owner, e.id))!.state).toBe("not_invited");
    const u = await user("aman@sharma.in");
    await expect(members.acceptInvite(u, tokenOf((r as { url: string }).url))).rejects.toThrow(
      DomainError,
    );
  });

  it("switching off unlinks and disables the login; a new invite brings them back", async () => {
    const e = await aman();
    const u = await user("aman@sharma.in");
    const r1 = await portal.inviteEmployeeToPortal(owner, e.id);
    await members.acceptInvite(u, tokenOf((r1 as { url: string }).url));

    await portal.removePortalAccess(owner, e.id);
    expect((await scoped(owner).findOne(Membership, { userId: u.id }).lean())!.status).toBe(
      "disabled",
    );
    expect(await q.getMyProfile({ ...owner, userId: u.id, role: "employee" })).toBeNull();
    expect((await portal.portalAccessStatus(owner, e.id))!.state).toBe("not_invited");

    const r2 = await portal.inviteEmployeeToPortal(owner, e.id);
    await members.acceptInvite(u, tokenOf((r2 as { url: string }).url));
    expect((await scoped(owner).findOne(Membership, { userId: u.id }).lean())!.status).toBe(
      "active",
    );
    expect((await portal.portalAccessStatus(owner, e.id))!.state).toBe("active");
  });

  it("never switches off an admin's login from here", async () => {
    const hr = await user("hr@sharma.in");
    const t = await members.inviteMember(owner, { email: "hr@sharma.in", role: "hr_admin" });
    await members.acceptInvite(hr, t);
    const e = await emp.createEmployee(owner, {
      ...job,
      firstName: "Neha",
      workEmail: "hr@sharma.in",
    });
    await portal.inviteEmployeeToPortal(owner, e.id); // links
    await expect(portal.removePortalAccess(owner, e.id)).rejects.toThrow("Settings → Members");
  });
});

describe("bulk invite", () => {
  it("lists staff without a login or invite, and invites them one by one", async () => {
    const a = await aman();
    const b = await emp.createEmployee(owner, { ...job, firstName: "Harpreet" });
    await setPersonalEmail(b.id, "harpreet@gmail.com");
    await emp.createEmployee(owner, { ...job, firstName: "Rohit" }); // no email
    const left = await emp.createEmployee(owner, {
      ...job,
      firstName: "Old",
      workEmail: "old@sharma.in",
      status: "exited",
      dateOfLeaving: "2026-06-30",
    });

    const before = await portal.listUninvited(owner);
    expect(before.ready.map((r) => r.email)).toEqual(["aman@sharma.in", "harpreet@gmail.com"]);
    expect(before.noEmail).toBe(1);

    const res = await portal.inviteManyToPortal(owner, [a.id, b.id, left.id]);
    expect(res).toMatchObject({ invited: 2, linked: 0 });
    expect(res.failed).toEqual([{ id: left.id, message: expect.stringContaining("has left") }]);
    expect((await portal.listUninvited(owner)).ready).toEqual([]);
  });

  it("caps one batch", async () => {
    const ids = Array.from({ length: portal.MAX_BULK_INVITES + 1 }, (_, i) =>
      i.toString(16).padStart(24, "0"),
    );
    await expect(portal.inviteManyToPortal(owner, ids)).rejects.toThrow("up to");
  });
});
