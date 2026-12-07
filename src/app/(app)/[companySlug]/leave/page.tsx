import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Leave" };

export default async function Page({ params }: PageProps<"/[companySlug]/leave">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="leave" />;
}
