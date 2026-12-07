import type { Types } from "mongoose";
import type { Role } from "@/lib/auth/roles";

/**
 * Who is acting, in which company. Built ONLY on the server from the session + membership
 * lookup (`requireMember`). Never construct it from client input (CLAUDE.md §6 rule 10).
 */
export type TenantContext = Readonly<{
  companyId: Types.ObjectId;
  companySlug: string;
  companyName: string;
  userId: Types.ObjectId;
  role: Role;
}>;
