import type { Metadata } from "next";
import { PlaceholderSection } from "@/components/shell/placeholder-section";

export const metadata: Metadata = { title: "Sales" };

export default async function Page({ params }: PageProps<"/[companySlug]/sales">) {
  const { companySlug } = await params;
  return <PlaceholderSection slug={companySlug} section="sales" />;
}
