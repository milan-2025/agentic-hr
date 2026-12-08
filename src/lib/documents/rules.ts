import { z } from "zod";

/** What employees and HR can upload. Pure: shared by the browser and the server. */
export const DOCUMENT_TYPES = [
  "aadhaar_masked",
  "pan_card",
  "photo",
  "address_proof",
  "bank_proof",
  "education",
  "experience_letter",
  "offer_letter",
  "other",
] as const;
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof documentTypeSchema>;

export const DOCUMENT_TYPE_INFO: Record<DocumentType, { label: string; hint?: string }> = {
  aadhaar_masked: {
    label: "Aadhaar (masked)",
    hint: "Download a masked Aadhaar from myaadhaar.uidai.gov.in (Download Aadhaar → choose “masked”). It shows only the last 4 digits. Please don't upload the full card.",
  },
  pan_card: { label: "PAN card" },
  photo: { label: "Passport-size photo" },
  address_proof: {
    label: "Address proof",
    hint: "Voter ID, driving licence, passport or a recent utility bill.",
  },
  bank_proof: {
    label: "Cancelled cheque / passbook",
    hint: "Shows the account number and IFSC for salary payments.",
  },
  education: { label: "Education certificate" },
  experience_letter: { label: "Experience / relieving letter" },
  offer_letter: { label: "Offer / appointment letter" },
  other: { label: "Other document" },
};

/** Documents the onboarding link asks for (others stay available under "Other"). */
export const ONBOARDING_DOCUMENT_TYPES: DocumentType[] = [
  "photo",
  "aadhaar_masked",
  "pan_card",
  "bank_proof",
  "address_proof",
  "education",
  "experience_letter",
];

export const ALLOWED_CONTENT_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
export type AllowedContentType = keyof typeof ALLOWED_CONTENT_TYPES;
export const contentTypeSchema = z.enum(
  Object.keys(ALLOWED_CONTENT_TYPES) as [AllowedContentType, ...AllowedContentType[]],
  { message: "Only PDF, JPG, PNG or WebP files" },
);

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB (photos are shrunk in the browser first)

export const uploadRequestSchema = z.object({
  type: documentTypeSchema,
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    // Keep names printable; they only label the download.
    .transform((n) => n.replace(/[^\w.\- ()]/g, "_")),
  contentType: contentTypeSchema,
  size: z
    .number()
    .int()
    .positive("The file is empty")
    .max(MAX_UPLOAD_BYTES, "Files must be 5 MB or smaller"),
});
export type UploadRequest = z.infer<typeof uploadRequestSchema>;

/** Who uploaded it: HR, the employee via their onboarding link, or the employee in /me. */
export type DocumentSource = "hr" | "onboarding" | "self";

/** Types an employee may upload for themselves in /me (HR-issued letters excluded). */
export const SELF_DOCUMENT_TYPES: DocumentType[] = [
  "photo",
  "aadhaar_masked",
  "pan_card",
  "bank_proof",
  "address_proof",
  "education",
  "experience_letter",
  "other",
];

/** A stored document as the browser sees it (dates already formatted on the server). */
export type DocumentItem = {
  id: string;
  type: DocumentType;
  fileName: string;
  contentType: string;
  size: number;
  source: DocumentSource;
  uploadedAt: string | null;
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
