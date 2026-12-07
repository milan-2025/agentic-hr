import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Employees" };

export default async function Page({ params }: PageProps<"/[companySlug]/employees">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="employees" />;
}
