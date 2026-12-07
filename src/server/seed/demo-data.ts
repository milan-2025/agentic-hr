import type { Role } from "@/lib/auth/roles";
import type { StateCode } from "@/lib/india/states";

/**
 * Demo dealership used by `pnpm seed`. Pure data, extended phase by phase:
 *   Phase 1 → branches, departments, designations, employee records for these people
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
  /** Informational until Phase 1 adds branches/designations. */
  branch: "Ludhiana" | "Jalandhar";
  designation: string;
};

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
