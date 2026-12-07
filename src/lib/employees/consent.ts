/**
 * Consent notice shown on the onboarding link before an employee submits personal data
 * (India's DPDP Act, CLAUDE.md §6 rule 14). The version is stored with the consent, so if
 * the text changes we know exactly what each person agreed to.
 *
 * ASSUMPTION: plain-language draft written for the pilot. Have it reviewed by a lawyer/CA
 * before production use, then bump CONSENT_VERSION.
 */
export const CONSENT_VERSION = "2026-12-v1";

export function consentNotice(companyName: string): { title: string; points: string[] } {
  return {
    title: `How ${companyName} uses your details`,
    points: [
      `${companyName} collects the details on this form to employ you and pay you: salary and commission, PF, ESI, Professional Tax and income-tax (TDS).`,
      "Your PAN and bank account number are stored encrypted. Only HR, payroll and the company owner can see them in full, and every view is recorded.",
      "We never store your full Aadhaar number, only the last 4 digits and a masked copy if you upload one.",
      "Your details are shared only where the law requires it (for example the EPFO, ESIC and the Income Tax Department) and with the bank that pays your salary.",
      `They are kept while you work at ${companyName} and afterwards only for as long as labour and tax laws require.`,
      "You can ask HR to see or correct your details at any time. You can also withdraw consent, but anything the law requires us to keep for payroll must stay.",
    ],
  };
}
