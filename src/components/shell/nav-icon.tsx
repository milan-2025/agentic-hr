import {
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarClock,
  House,
  LayoutDashboard,
  Plane,
  ReceiptText,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  UserRound,
  UserRoundCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { NavIcon as NavIconKey } from "@/lib/nav";

const ICONS: Record<NavIconKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  employees: Users,
  organisation: Building2,
  attendance: CalendarCheck,
  "attendance-setup": CalendarClock,
  leave: Plane,
  payroll: Wallet,
  sales: TrendingUp,
  rules: SlidersHorizontal,
  recruitment: Briefcase,
  members: UserRoundCog,
  settings: Settings,
  home: House,
  payslips: ReceiptText,
  profile: UserRound,
  me: UserRound,
};

export function NavIcon({ icon, className }: { icon: NavIconKey; className?: string }) {
  const Icon = ICONS[icon];
  return <Icon className={className} aria-hidden />;
}
