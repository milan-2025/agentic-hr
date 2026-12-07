import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "My payslips" };

export default async function Page({ params }: PageProps<"/[companySlug]/me/payslips">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="me-payslips" />;
}
