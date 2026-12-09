import type { Role } from "@/lib/auth/roles";
import type { StateCode } from "@/lib/india/states";

/**
 * Demo dealership used by `pnpm seed`. Pure data, extended phase by phase:
 *   Phase 1 → branches, departments, designations, employee records for these people ✓
 *   Phase 2 → shifts, holidays, office locations, work modes
 *   Phase 3 → salary plans;  Phase 4 → products + 6 months of sales;  Phase 5 → snapshots
 * Emails use the reserved `.test` TLD, so nothing is ever delivered to a real inbox.
 */
export const DEMO_COMPANY = {
  name: "Demo Motors",
  slug: "demo-motors",
  state: "PB" as StateCode,
} as const;

export const DEMO_EMAIL_DOMAIN = "demo-motors.test";

export type DemoPerson = {
  name: string;
  /** Local part of the email; full email is `${handle}@${DEMO_EMAIL_DOMAIN}`. */
  handle: string;
  role: Role;
  branch: DemoBranch;
  designation: string;
};

export type DemoBranch = "Ludhiana" | "Jalandhar";

export const DEMO_BRANCHES: {
  name: DemoBranch;
  code: string;
  city: string;
  isHeadOffice: boolean;
}[] = [
  { name: "Ludhiana", code: "LDH", city: "Ludhiana", isHeadOffice: true },
  { name: "Jalandhar", code: "JAL", city: "Jalandhar", isHeadOffice: false },
];

export const DEMO_DESIGNATIONS: { name: string; isSalesRole: boolean }[] = [
  { name: "Managing Director", isSalesRole: false },
  { name: "HR Manager", isSalesRole: false },
  { name: "Accounts & Payroll", isSalesRole: false },
  { name: "Showroom Manager", isSalesRole: true },
  { name: "Senior Sales Executive", isSalesRole: true },
  { name: "Sales Executive", isSalesRole: true },
  { name: "Sales Trainee", isSalesRole: true },
];

export const DEMO_DEPARTMENTS = ["Management", "HR & Admin", "Accounts", "Sales"] as const;

export function demoDepartment(p: DemoPerson): (typeof DEMO_DEPARTMENTS)[number] {
  if (p.role === "owner") return "Management";
  if (p.role === "hr_admin") return "HR & Admin";
  if (p.role === "payroll_admin") return "Accounts";
  return "Sales";
}

/** Deterministic joining dates (2016–2025) so the demo looks lived-in. */
export function demoJoiningDate(index: number): string {
  if (index === 0) return "2015-04-01";
  const year = 2016 + ((index * 3) % 10);
  const month = ((index * 5) % 12) + 1;
  const day = ((index * 7) % 27) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export const DEMO_PEOPLE: DemoPerson[] = [
  {
    name: "Rajesh Sharma",
    handle: "owner",
    role: "owner",
    branch: "Ludhiana",
    designation: "Managing Director",
  },
  {
    name: "Neha Kapoor",
    handle: "hr",
    role: "hr_admin",
    branch: "Ludhiana",
    designation: "HR Manager",
  },
  {
    name: "Vikram Mehta",
    handle: "payroll",
    role: "payroll_admin",
    branch: "Ludhiana",
    designation: "Accounts & Payroll",
  },
  {
    name: "Gurpreet Singh",
    handle: "gurpreet",
    role: "manager",
    branch: "Ludhiana",
    designation: "Showroom Manager",
  },
  {
    name: "Anjali Verma",
    handle: "anjali",
    role: "manager",
    branch: "Jalandhar",
    designation: "Showroom Manager",
  },
  // 20 salespeople (Phase 4 gives them sales + commission)
  {
    name: "Aman Gill",
    handle: "aman",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Harpreet Kaur",
    handle: "harpreet",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Rohit Kumar",
    handle: "rohit",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Simran Kaur",
    handle: "simran",
    role: "employee",
    branch: "Ludhiana",
    designation: "Senior Sales Executive",
  },
  {
    name: "Manpreet Singh",
    handle: "manpreet",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Pooja Sharma",
    handle: "pooja",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Karan Malhotra",
    handle: "karan",
    role: "employee",
    branch: "Ludhiana",
    designation: "Senior Sales Executive",
  },
  {
    name: "Jaspreet Singh",
    handle: "jaspreet",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Deepak Yadav",
    handle: "deepak",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Trainee",
  },
  {
    name: "Ritu Arora",
    handle: "ritu",
    role: "employee",
    branch: "Ludhiana",
    designation: "Sales Executive",
  },
  {
    name: "Sandeep Bansal",
    handle: "sandeep",
    role: "employee",
    branch: "Jalandhar",
    designation: "Senior Sales Executive",
  },
  {
    name: "Nisha Gupta",
    handle: "nisha",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Arjun Sethi",
    handle: "arjun",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Kavita Rani",
    handle: "kavita",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Mohit Chawla",
    handle: "mohit",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Trainee",
  },
  {
    name: "Priya Nair",
    handle: "priya",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Sukhwinder Singh",
    handle: "sukhwinder",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Ankit Jain",
    handle: "ankit",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Mehak Bedi",
    handle: "mehak",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Executive",
  },
  {
    name: "Vivek Thakur",
    handle: "vivek",
    role: "employee",
    branch: "Jalandhar",
    designation: "Sales Trainee",
  },
];

export function demoEmail(p: Pick<DemoPerson, "handle">): string {
  return `${p.handle}@${DEMO_EMAIL_DOMAIN}`;
}

/**
 * Office locations: approximate city-centre coordinates, for the demo only. Real companies
 * set theirs from the showroom with "Use my current location".
 */
export const DEMO_BRANCH_GEO: Record<DemoBranch, { lat: number; lng: number }> = {
  Ludhiana: { lat: 30.901, lng: 75.8573 },
  Jalandhar: { lat: 31.326, lng: 75.5762 },
};

export const DEMO_EXTRA_SHIFT = {
  name: "Showroom late shift",
  startTime: "11:00",
  endTime: "20:00",
  graceMinutes: 10,
  fullDayMinutes: 480,
  halfDayMinutes: 240,
  weeklyOffs: [{ weekday: 0, weeks: "all" as const }],
};

/** Work setups that differ from "office, default shift". */
export const DEMO_WORK: Record<
  string,
  { workMode: "hybrid" | "field" | "office"; wfhDays?: number[]; lateShift?: boolean }
> = {
  hr: { workMode: "hybrid", wfhDays: [5] }, // Friday from home
  payroll: { workMode: "hybrid", wfhDays: [4, 5] },
  karan: { workMode: "field" },
  deepak: { workMode: "field" },
  pooja: { workMode: "office", lateShift: true },
};

/**
 * Demo festival holidays. Festival dates change every year and by state: real companies
 * enter their own (only 26 Jan, 15 Aug and 2 Oct are fixed national dates).
 */
export const DEMO_FESTIVALS: { date: string; name: string; optional: boolean }[] = [
  { date: "2027-01-13", name: "Lohri", optional: false },
  { date: "2027-04-14", name: "Baisakhi", optional: true },
];
