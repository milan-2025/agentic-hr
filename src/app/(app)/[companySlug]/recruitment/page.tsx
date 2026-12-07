import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Recruitment" };

export default async function Page({ params }: PageProps<"/[companySlug]/recruitment">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="recruitment" />;
}
