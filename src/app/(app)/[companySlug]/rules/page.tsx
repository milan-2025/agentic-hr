import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Salary rules" };

export default async function Page({ params }: PageProps<"/[companySlug]/rules">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="rules" />;
}
