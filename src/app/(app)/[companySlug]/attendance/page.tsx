import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Attendance" };

export default async function Page({ params }: PageProps<"/[companySlug]/attendance">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="attendance" />;
}
