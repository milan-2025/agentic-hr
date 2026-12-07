import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Company settings" };

export default async function Page({ params }: PageProps<"/[companySlug]/settings">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="settings" />;
}
