import type { Types } from "mongoose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { AuditLog, Membership, User } from "@/lib/db/models";
import { scoped, type TenantContext } from "@/lib/tenant";
import type { Role } from "@/lib/auth/roles";
import { DomainError, ForbiddenError } from "@/server/errors";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
});

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    sent.push(m);
  },
}));

const company = await import("@/server/services/company");
const members = await import("@/server/services/members");

async function user(email: string, name = email.split("@")[0]!) {
  const u = await User.create({ email, name, emailVerifiedAt: new Date() });
  return { id: u._id as Types.ObjectId, email: u.email };
}

async function ownerCtx(slug = "sharma-motors"): Promise<TenantContext> {
  const owner = await user(`owner@${slug}.in`, "Owner");
  await company.createCompany(owner, { name: "Sharma Motors", slug, state: "PB" });
  const m = await Membership.findOne({ userId: owner.id }).setOptions({ skipTenantGuard: true });
  return {
    companyId: m!.companyId,
    companySlug: slug,
    companyName: "Sharma Motors",
    userId: owner.id,
    role: "owner",
  };
}

async function inviteAndAccept(ctx: TenantContext, email: string, role: Role) {
  const u = await user(email);
  const token = await members.inviteMember(ctx, { email, role });
  await members.acceptInvite(u, token);
  const m = await scoped(ctx).findOne(Membership, { userId: u.id });
  const asCtx: TenantContext = { ...ctx, userId: u.id, role };
  return { user: u, membershipId: String(m!._id), ctx: asCtx };
}

describe("createCompany", () => {
  it("creates company + owner membership + audit row atomically", async () => {
    const ctx = await ownerCtx();
    const ms = await scoped(ctx).find(Membership).lean();
    expect(ms.map((m) => m.role)).toEqual(["owner"]);
    const audit = await scoped(ctx).find(AuditLog).lean();
    expect(audit.map((a) => a.action)).toEqual(["company.created"]);
  });

  it("rejects a taken slug with a field error", async () => {
    await ownerCtx("taken-slug");
    const other = await user("x@y.in");
    await expect(
      company.createCompany(other, { name: "Other", slug: "taken-slug", state: "DL" }),
    ).rejects.toMatchObject({ field: "slug" });
  });

  it("suggests the next free slug", async () => {
    await ownerCtx("sharma-motors");
    expect(await company.suggestSlug("Sharma Motors")).toBe("sharma-motors-2");
  });

  it("lists only the user's companies", async () => {
    const ctx = await ownerCtx("acme");
    await ownerCtx("other-co");
    const mine = await company.listMyCompanies(ctx.userId);
    expect(mine).toEqual([{ slug: "acme", name: "Sharma Motors", role: "owner" }]);
  });
});

describe("invites", () => {
  it("invite → accept creates a membership with the invited role and audits it", async () => {
    const ctx = await ownerCtx();
    sent.length = 0;
    const { user: u } = await inviteAndAccept(ctx, "hr@sharma.in", "hr_admin");
    expect(sent[0]?.to).toBe("hr@sharma.in");
    const m = await scoped(ctx).findOne(Membership, { userId: u.id }).lean();
    expect(m?.role).toBe("hr_admin");
    const actions = (await scoped(ctx).find(AuditLog).lean()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["member.invited", "member.joined"]));
  });

  it("can only be accepted by the invited email", async () => {
    const ctx = await ownerCtx();
    const token = await members.inviteMember(ctx, { email: "right@x.in", role: "employee" });
    const wrong = await user("wrong@x.in");
    await expect(members.acceptInvite(wrong, token)).rejects.toThrow(/sent to right@x.in/);
  });

  it("is single-use", async () => {
    const ctx = await ownerCtx();
    const u = await user("e@x.in");
    const token = await members.inviteMember(ctx, { email: "e@x.in", role: "employee" });
    await members.acceptInvite(u, token);
    await expect(members.acceptInvite(u, token)).rejects.toBeInstanceOf(DomainError);
  });

  it("expires after 7 days", async () => {
    const ctx = await ownerCtx();
    const u = await user("e@x.in");
    const t0 = new Date();
    const token = await members.inviteMember(ctx, { email: "e@x.in", role: "employee" }, t0);
    const later = new Date(t0.getTime() + members.INVITE_TTL_MS + 1000);
    await expect(members.acceptInvite(u, token, later)).rejects.toThrow(/expired/);
  });

  it("re-inviting revokes the previous link", async () => {
    const ctx = await ownerCtx();
    const u = await user("e@x.in");
    const first = await members.inviteMember(ctx, { email: "e@x.in", role: "employee" });
    await members.inviteMember(ctx, { email: "e@x.in", role: "manager" });
    await expect(members.acceptInvite(u, first)).rejects.toBeInstanceOf(DomainError);
  });

  it("revoked invites can't be accepted", async () => {
    const ctx = await ownerCtx();
    const u = await user("e@x.in");
    const token = await members.inviteMember(ctx, { email: "e@x.in", role: "employee" });
    const [pending] = await members.listPendingInvites(ctx);
    await members.revokeInvite(ctx, pending!.inviteId);
    await expect(members.acceptInvite(u, token)).rejects.toBeInstanceOf(DomainError);
  });

  it("shows pending invites for the user's email and accepts by id", async () => {
    const ctx = await ownerCtx();
    const u = await user("new@x.in");
    await members.inviteMember(ctx, { email: "new@x.in", role: "manager" });
    const pending = await members.listInvitesForEmail("NEW@x.in");
    expect(pending).toEqual([
      { inviteId: expect.any(String), companyName: "Sharma Motors", role: "manager" },
    ]);
    await members.acceptInviteById(u, pending[0]!.inviteId);
    expect(await members.listInvitesForEmail("new@x.in")).toEqual([]);
    expect((await members.listMembers(ctx)).find((m) => m.email === "new@x.in")?.role).toBe(
      "manager",
    );
  });

  it("accept-by-id still requires the matching email", async () => {
    const ctx = await ownerCtx();
    await members.inviteMember(ctx, { email: "victim@x.in", role: "owner" });
    const [pending] = await members.listInvitesForEmail("victim@x.in");
    const attacker = await user("attacker@x.in");
    await expect(members.acceptInviteById(attacker, pending!.inviteId)).rejects.toThrow(
      /sent to victim@x.in/,
    );
  });

  it("hr_admin cannot invite an owner or payroll_admin", async () => {
    const ctx = await ownerCtx();
    const { ctx: hr } = await inviteAndAccept(ctx, "hr@x.in", "hr_admin");
    await expect(
      members.inviteMember(hr, { email: "boss@x.in", role: "owner" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      members.inviteMember(hr, { email: "pay@x.in", role: "payroll_admin" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("managers and employees cannot invite at all", async () => {
    const ctx = await ownerCtx();
    const { ctx: mgr } = await inviteAndAccept(ctx, "mgr@x.in", "manager");
    await expect(
      members.inviteMember(mgr, { email: "e@x.in", role: "employee" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("refuses to invite an existing member", async () => {
    const ctx = await ownerCtx();
    await inviteAndAccept(ctx, "e@x.in", "employee");
    await expect(
      members.inviteMember(ctx, { email: "e@x.in", role: "manager" }),
    ).rejects.toMatchObject({ field: "email" });
  });
});

describe("roles & removal", () => {
  it("owner can change roles; change is audited with before/after", async () => {
    const ctx = await ownerCtx();
    const { membershipId } = await inviteAndAccept(ctx, "e@x.in", "employee");
    await members.changeMemberRole(ctx, membershipId, "manager");
    const log = await scoped(ctx).findOne(AuditLog, { action: "member.role_changed" }).lean();
    expect(log?.before).toEqual({ role: "employee" });
    expect(log?.after).toEqual({ role: "manager" });
  });

  it("the last owner cannot be demoted or removed", async () => {
    const ctx = await ownerCtx();
    const own = await scoped(ctx).findOne(Membership, { userId: ctx.userId });
    await expect(members.changeMemberRole(ctx, String(own!._id), "hr_admin")).rejects.toThrow(
      /at least one owner/,
    );
    await expect(members.removeMember(ctx, String(own!._id))).rejects.toThrow(/only owner/);
  });

  it("an owner can step down once there's another owner", async () => {
    const ctx = await ownerCtx();
    await inviteAndAccept(ctx, "owner2@x.in", "owner");
    const own = await scoped(ctx).findOne(Membership, { userId: ctx.userId });
    await members.changeMemberRole(ctx, String(own!._id), "hr_admin");
    expect((await scoped(ctx).findById(Membership, own!._id))?.role).toBe("hr_admin");
  });

  it("hr_admin cannot touch an owner", async () => {
    const ctx = await ownerCtx();
    const { ctx: hr } = await inviteAndAccept(ctx, "hr@x.in", "hr_admin");
    const own = await scoped(ctx).findOne(Membership, { userId: ctx.userId });
    await expect(members.changeMemberRole(hr, String(own!._id), "employee")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(members.removeMember(hr, String(own!._id))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("removed members can rejoin via a new invite", async () => {
    const ctx = await ownerCtx();
    const { user: u, membershipId } = await inviteAndAccept(ctx, "e@x.in", "employee");
    await members.removeMember(ctx, membershipId);
    expect((await members.listMembers(ctx)).map((m) => m.email)).not.toContain("e@x.in");
    const token = await members.inviteMember(ctx, { email: "e@x.in", role: "manager" });
    await members.acceptInvite(u, token);
    const row = (await members.listMembers(ctx)).find((m) => m.email === "e@x.in");
    expect(row?.role).toBe("manager");
  });

  it("can't manage members of another company by id", async () => {
    const a = await ownerCtx("company-a");
    const b = await ownerCtx("company-b");
    const { membershipId } = await inviteAndAccept(b, "e@b.in", "employee");
    await expect(members.removeMember(a, membershipId)).rejects.toThrow(/not found/);
    await expect(members.changeMemberRole(a, membershipId, "owner")).rejects.toThrow(/not found/);
  });
});
