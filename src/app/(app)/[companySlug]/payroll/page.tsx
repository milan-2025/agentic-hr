import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Payroll" };

export default async function Page({ params }: PageProps<"/[companySlug]/payroll">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="payroll" />;
}
