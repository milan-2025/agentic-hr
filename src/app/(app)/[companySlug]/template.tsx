import { PageTransition } from "@/components/motion";

/** Re-mounts on every navigation inside a company → fade + slight slide. */
export default function CompanyTemplate({ children }: { children: React.ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
