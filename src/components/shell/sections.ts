import type { NavIcon } from "@/lib/nav";

/** What each not-yet-built section will do, shown on its placeholder page. */
export const SECTIONS = {
  employees: {
    icon: "employees",
    title: "Employees",
    phase: 1,
    blurb: "Your staff directory with profiles, documents, bulk Excel import and onboarding links.",
  },
  attendance: {
    icon: "attendance",
    title: "Attendance",
    phase: 2,
    blurb: "Shifts, holidays, web check-in/out and biometric imports, rolled up into paid days.",
  },
  leave: {
    icon: "leave",
    title: "Leave",
    phase: 2,
    blurb: "Leave policies, balances and a simple apply → approve flow.",
  },
  payroll: {
    icon: "payroll",
    title: "Payroll",
    phase: 3,
    blurb: "Monthly payroll runs: Draft → Checks → Review → Approved → Locked, with payslips.",
  },
  sales: {
    icon: "sales",
    title: "Sales",
    phase: 4,
    blurb: "Sales entries and approvals that feed commission, with returns and clawbacks.",
  },
  rules: {
    icon: "rules",
    title: "Salary rules",
    phase: 4,
    blurb:
      "Build salary and commission rules as blocks, then test them in the “What if?” simulator.",
  },
  recruitment: {
    icon: "recruitment",
    title: "Recruitment",
    phase: 7,
    blurb: "Job posts, a candidate pipeline, offers and one-click conversion to employee.",
  },
  settings: {
    icon: "settings",
    title: "Company settings",
    phase: 1,
    blurb: "Company profile, states, PF/ESI registration and payroll settings like pay day.",
  },
  me: {
    icon: "home",
    title: "My space",
    phase: 1,
    blurb: "Your earnings this month, target progress and quick links, all in one place.",
  },
  "me-attendance": {
    icon: "attendance",
    title: "My attendance",
    phase: 2,
    blurb: "Check in and out, and see your attendance and leave balance.",
  },
  "me-payslips": {
    icon: "payslips",
    title: "My payslips",
    phase: 3,
    blurb: "Every payslip, with each rupee explained line by line.",
  },
  "me-sales": {
    icon: "sales",
    title: "My sales",
    phase: 4,
    blurb: "Every sale you made, the commission it earned, and how close you are to the next slab.",
  },
  "me-profile": {
    icon: "profile",
    title: "My profile",
    phase: 1,
    blurb: "Your personal, bank and tax details, and your documents.",
  },
} as const satisfies Record<string, { icon: NavIcon; title: string; phase: number; blurb: string }>;

export type SectionKey = keyof typeof SECTIONS;
