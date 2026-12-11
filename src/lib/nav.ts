import { can, type Permission } from "@/lib/auth/rbac";
import type { Role } from "@/lib/auth/roles";

/**
 * Navigation config (pure, no React). Icons are referenced by key so this module stays
 * serialisable and testable; components map keys to lucide icons.
 * An item is shown if the role has ANY of its `anyOf` permissions.
 */
export type NavIcon =
  | "dashboard"
  | "employees"
  | "organisation"
  | "attendance"
  | "attendance-setup"
  | "leave"
  | "payroll"
  | "sales"
  | "rules"
  | "recruitment"
  | "members"
  | "settings"
  | "home"
  | "payslips"
  | "profile"
  | "me";

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: NavIcon;
};

export type NavGroup = { label: string; items: NavItem[] };

type ItemDef = Omit<NavItem, "href"> & { path: string; anyOf: Permission[] };

const ADMIN_GROUPS: { label: string; items: ItemDef[] }[] = [
  {
    label: "Overview",
    items: [
      {
        key: "dashboard",
        label: "Dashboard",
        path: "dashboard",
        icon: "dashboard",
        anyOf: ["employees:read", "team:read", "payroll:read", "members:read"],
      },
    ],
  },
  {
    label: "People",
    items: [
      {
        key: "employees",
        label: "Employees",
        path: "employees",
        icon: "employees",
        anyOf: ["employees:read", "team:read"],
      },
      {
        key: "attendance",
        label: "Attendance",
        path: "attendance",
        icon: "attendance",
        anyOf: ["employees:read", "attendance:approve"],
      },
      {
        key: "leave",
        label: "Leave",
        path: "leave",
        icon: "leave",
        anyOf: ["employees:read", "leave:approve"],
      },
    ],
  },
  {
    label: "Money",
    items: [
      {
        key: "payroll",
        label: "Payroll",
        path: "payroll",
        icon: "payroll",
        anyOf: ["payroll:read"],
      },
      { key: "sales", label: "Sales", path: "sales", icon: "sales", anyOf: ["sales:approve"] },
      {
        key: "rules",
        label: "Salary rules",
        path: "rules",
        icon: "rules",
        anyOf: ["rules:write"],
      },
    ],
  },
  {
    label: "Hiring",
    items: [
      {
        key: "recruitment",
        label: "Recruitment",
        path: "recruitment",
        icon: "recruitment",
        anyOf: ["employees:write"],
      },
    ],
  },
  {
    label: "Company",
    items: [
      {
        key: "organisation",
        label: "Organisation",
        path: "settings/organisation",
        icon: "organisation",
        anyOf: ["org:write"],
      },
      {
        key: "attendance-setup",
        label: "Attendance setup",
        path: "settings/attendance",
        icon: "attendance-setup",
        anyOf: ["org:write"],
      },
      {
        key: "members",
        label: "Members",
        path: "settings/members",
        icon: "members",
        anyOf: ["members:read"],
      },
      {
        key: "settings",
        label: "Settings",
        path: "settings",
        icon: "settings",
        anyOf: ["company:manage"],
      },
    ],
  },
];

/** Employee self-service: the five bottom tabs (CLAUDE.md §7). */
const SELF_ITEMS: Omit<ItemDef, "anyOf">[] = [
  { key: "me", label: "Home", path: "me", icon: "home" },
  { key: "me-attendance", label: "Attendance", path: "me/attendance", icon: "attendance" },
  { key: "me-payslips", label: "Payslips", path: "me/payslips", icon: "payslips" },
  { key: "me-sales", label: "Sales", path: "me/sales", icon: "sales" },
  { key: "me-profile", label: "Profile", path: "me/profile", icon: "profile" },
];

export type Nav = {
  /** "employee" → bottom tabs on mobile, no drawer; "admin" → drawer on mobile. */
  mode: "employee" | "admin";
  groups: NavGroup[];
  /** Bottom tab items (employee mode only). */
  tabs: NavItem[];
  /** Where "home" is for this role. */
  homeHref: string;
};

/**
 * `hasEmployeeRecord`: the login is linked to an employee (managers, HR and owners usually
 * are: they get paid and mark attendance like everyone else). Admin roles then also get
 * "My space" with the same pages an employee has.
 */
export function buildNav(
  role: Role,
  slug: string,
  opts: { hasEmployeeRecord?: boolean } = {},
): Nav {
  const href = (path: string) => `/${slug}/${path}`;
  const selfItems: NavItem[] = SELF_ITEMS.map(({ path, ...i }) => ({ ...i, href: href(path) }));

  if (role === "employee") {
    return {
      mode: "employee",
      groups: [{ label: "My space", items: selfItems }],
      tabs: selfItems,
      homeHref: href("me"),
    };
  }

  const groups = ADMIN_GROUPS.map((g) => ({
    label: g.label,
    items: g.items
      .filter((i) => i.anyOf.some((p) => can(role, p)))
      .map(({ path, anyOf: _anyOf, ...i }) => ({ ...i, href: href(path) })),
  })).filter((g) => g.items.length > 0);

  if (opts.hasEmployeeRecord ?? true) {
    // Right after the overview: their own pay and attendance matter as much as the team's.
    const own: NavGroup = {
      label: "My space",
      items: selfItems.map((i) => ({
        ...i,
        label: i.key === "me" ? "My home" : `My ${i.label.toLowerCase()}`,
      })),
    };
    groups.splice(groups[0]?.label === "Overview" ? 1 : 0, 0, own);
  }

  return { mode: "admin", groups, tabs: [], homeHref: href("dashboard") };
}

/** Can this role open the section with this nav key? Pages use it as a server-side guard. */
export function navAllows(role: Role, key: string): boolean {
  return buildNav(role, "_")
    .groups.flatMap((g) => g.items)
    .some((i) => i.key === key);
}

/**
 * Which nav item is active for a pathname: the longest matching href wins, so
 * /x/settings/members highlights "Members", not "Settings".
 */
export function activeNavKey(nav: Nav, pathname: string): string | null {
  let best: NavItem | null = null;
  for (const item of nav.groups.flatMap((g) => g.items)) {
    const match = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (match && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.key ?? null;
}
