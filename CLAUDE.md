# CLAUDE.md — AgenticHR

This file is read by Claude Code at the start of every session. It explains what we are
building, how the code is organised, the rules that must never be broken, and the build
roadmap. Keep it up to date: when a roadmap item is finished, tick its checkbox.

---

## 1. What is AgenticHR?

AgenticHR is an AI-integrated HRMS (HR + payroll software) sold as a monthly subscription (SaaS).

**First customers:** Indian SMEs with 50–500 employees that have **sales staff paid basic
salary + commission**: bike/car dealerships, showrooms, retail chains, real estate,
insurance and pharma sales teams.

**Why they will buy it:** Their commission and bonus maths is done in Excel today, it is
full of mistakes, and salespeople fight with HR every month. AgenticHR lets each company build
its own salary rules (fixed pay, commission slabs, targets, streak bonuses based on past
months), calculates payroll correctly, explains every rupee to the employee, and keeps the
company compliant with India's new labour codes.

**The employee journey we cover:**
Applied for job → hired → joined → attendance & leave → paid correctly every month
(salary + commission + bonuses) → leaves with a proper Full & Final settlement.

---

## 2. Glossary (plain language)

The developer is not from HR. Use these meanings, and explain HR terms simply in UI copy.

| Term | Meaning |
|---|---|
| CTC | Cost to Company: total yearly amount a company spends on an employee |
| Basic | Main fixed part of salary; many other things are calculated from it |
| Allowances | Extra parts on top of basic (HRA = house rent, conveyance, special allowance) |
| Gross | Total monthly earnings before deductions |
| Net / take-home | What actually reaches the bank account |
| PF / EPF | Provident Fund: retirement savings, cut from salary + company adds a share |
| ESI | Health insurance scheme for lower-salary workers |
| PT | Professional Tax: small state tax, rules differ per state |
| LWF | Labour Welfare Fund: small state contribution, differs per state |
| TDS | Income tax deducted from salary by the company |
| Old / New regime | Two income-tax systems; employee chooses one |
| Gratuity | Lump sum paid when someone leaves after ~5 years of service |
| LOP | Loss of Pay: salary cut for unapproved absent days |
| F&F | Full & Final settlement: last payment when someone leaves |
| Arrears | Correction amount for a past month, paid/recovered in the current month |
| Clawback | Taking back commission already paid (e.g. sale cancelled/returned) |
| Labour codes | 4 new Indian labour laws (in force from 21 Nov 2025) replacing 29 old ones |
| 50% wage rule | Under the labour codes, basic + DA must be at least 50% of total pay; excess allowances are added back to "wages" for PF/gratuity |
| ECR | Monthly PF return file uploaded to the EPFO portal |
| Form 16 / 24Q | Yearly tax certificate to employee / quarterly TDS return |
| ATS | Applicant Tracking System: the recruitment pipeline |

---

## 3. Tech stack

- **Framework:** Next.js (latest stable, App Router), TypeScript strict mode, React Server Components by default
- **Database:** MongoDB (Atlas, replica set, so multi-document transactions work) with **Mongoose**
- **Auth:** NextAuth v4 (`next-auth@4`; chosen over v5 beta), no DB adapter: users/accounts are our own Mongoose models
  - Email + password (Credentials provider), passwords hashed with **argon2** (or bcrypt cost ≥ 12)
  - "Continue with Google" (Google provider)
  - MongoDB adapter for users/accounts; **JWT session strategy** (required with Credentials)
  - Email verification + forgot-password via email (Brevo)
  - Google sign-in links to an existing account only when the Google email is verified and matches
- **Validation:** Zod on every input (forms, server actions, API routes, AI outputs)
- **UI:** Tailwind CSS + shadcn/ui (Radix) + **Motion** (`motion/react`, formerly Framer Motion) + lucide-react icons
- **Charts:** Recharts
- **Money maths:** `decimal.js`; amounts stored as **integer paise**
- **PDF (payslips, letters):** @react-pdf/renderer
- **Excel/CSV import-export:** SheetJS (xlsx) / papaparse
- **AI:** Anthropic API (`@anthropic-ai/sdk`); model name from env var `AI_MODEL`, never hardcoded
- **Email:** Brevo (transactional email REST API, called with fetch)
- **File storage:** S3-compatible (Cloudflare R2 or AWS S3) with signed URLs
- **Tests:** Vitest (unit, especially payroll engine) + Playwright (E2E, incl. mobile viewport)
- **Lint/format:** ESLint + Prettier
- **Package manager:** pnpm

Check the current stable versions with `pnpm view <pkg> version` before installing; do not assume versions from memory.

---

## 4. Commands

```bash
pnpm install          # install deps
pnpm dev              # run locally on http://localhost:3000
pnpm build            # production build (must pass before any phase is "done")
pnpm lint             # eslint
pnpm typecheck        # tsc --noEmit
pnpm test             # vitest unit tests
pnpm test:e2e         # playwright
pnpm seed             # seed demo company (dealership with 25 staff, 6 months of sales)
```

Add these scripts to package.json during Phase 0 if missing.

---

## 5. Folder structure

```
src/
  app/
    (marketing)/            # landing page, pricing
    (auth)/                 # login, signup, verify-email, reset-password
    (app)/[companySlug]/    # the logged-in product, everything tenant-scoped
      dashboard/
      employees/
      attendance/
      leave/
      payroll/              # runs, payslips, salary plans
      sales/                # sales entries, commission statements
      rules/                # salary + commission rule builder & simulator
      recruitment/
      settings/
      me/                   # employee self-service (mobile-first), tenant-scoped like the rest
    api/                    # route handlers: webhooks, file uploads, external integrations
  components/
    ui/                     # shadcn components
    motion/                 # reusable animation wrappers (FadeIn, Stagger, CountUp, PageTransition)
    shared/
  lib/
    db/                     # mongoose connection + models
    auth/                   # auth.js config, RBAC helpers
    tenant/                 # tenant-scoped query helpers
    payroll/                # PURE payroll engine (no DB, no network) — see rules below
    rules-engine/           # PURE evaluator for salary/commission rules
    statutory/              # PF, ESI, PT, LWF, TDS calculators (pure, config-driven)
    ai/                     # AI prompts, tool schemas, zod output schemas
    money.ts                # paise helpers, rounding, formatting (₹1,23,456)
    audit.ts                # audit log writer
  server/
    actions/                # server actions (mutations), all zod-validated + RBAC-checked
    services/               # business logic that touches DB (calls pure lib functions)
tests/
  payroll/                  # golden test cases for payroll + commission
  e2e/
```

---

## 6. NON-NEGOTIABLE RULES

### Money & payroll correctness
1. **AI never calculates money.** All salary, commission, tax and deduction maths runs in the
   deterministic engine in `src/lib/payroll` and `src/lib/rules-engine`. AI may only *explain*,
   *flag*, *draft rules for human approval*, and *read documents*.
2. **Store money as integer paise** (`amountPaise: number`). Never store floats for money.
   Use `decimal.js` for intermediate % maths. Round only at defined points (per component, using the
   company's rounding setting; default: round half up to the nearest rupee).
3. The payroll engine and rules engine are **pure functions**: same input → same output. No DB calls,
   no `Date.now()`, no randomness inside them. Pass the payroll month and all data in.
4. **Every engine change needs tests.** Add golden cases in `tests/payroll/` with expected outputs
   worked out by hand in the test comments.
5. **Never use `eval`, `new Function`, or string code execution** for user-defined rules. Rules are
   JSON, validated by Zod, evaluated by our own evaluator.
6. **Statutory rates are configuration, not code.** PF/ESI rates, wage ceilings, PT/LWF state slabs
   and tax slabs live in a `statutoryConfig` collection with `effectiveFrom` dates. Seed values must
   be marked `verified: false` until the developer confirms them with a CA or official source.
7. **Locked = immutable.** Once a payroll run is approved and locked, its payslips and monthly
   performance snapshots never change. Corrections become **adjustment/arrears entries** in a later month.
8. **Rules are versioned.** Every salary plan and commission rule version has `effectiveFrom`
   (and optional `effectiveTo`). A month is always calculated with the versions active for that month.
9. Finalising a payroll run happens inside a **MongoDB transaction**.

### Multi-tenancy & security
10. Every tenant document has `companyId`. **All queries go through `src/lib/tenant` helpers** that
    inject `companyId` from the session. Never take `companyId` from the client.
11. RBAC roles: `owner`, `hr_admin`, `payroll_admin`, `manager`, `employee`. Check permissions in every
    server action and route handler, not only in the UI.
    **Maker-checker for payroll:** `payroll_admin` prepares a run (Draft → Checks → Review), but only
    the `owner` can approve + lock it (`payroll:approve`).
12. Sensitive fields (PAN, bank account number, salary details) are **encrypted at rest** (field-level
    encryption). **Never store full Aadhaar numbers**: store masked (last 4 digits) only.
13. Write to the **audit log** for: rule changes, salary changes, payroll approve/lock, adjustments,
    role changes, exports.
14. Follow India's DPDP Act basics: collect only needed data, show consent text at employee onboarding,
    support data export/delete requests for ex-employees after legal retention periods.
15. Secrets only in `.env.local` (never committed). Keep `.env.example` updated.

### Code style
16. TypeScript strict, no `any`. Zod schemas are the source of truth; infer types from them.
17. Server Components by default; `"use client"` only for interactive pieces.
18. Mutations through server actions in `src/server/actions` (zod-validated, RBAC-checked, audited).
19. Small files, clear names. Business logic never lives inside React components.
20. Indian formatting everywhere: `₹1,23,456.00`, dates `DD MMM YYYY`, timezone Asia/Kolkata.

---

## 7. UI & animation guidelines

The UI must feel **premium, fast, and alive**, and be fully usable on a ₹10,000 Android phone.

### Visual direction
- Dark-first with a polished light mode. Base: deep ink (`#0B0D17`), surfaces slightly lighter with
  subtle borders; one bold accent (signal lime `#C6F432`) for primary actions and positive numbers;
  coral (`#FF6B5B`) for warnings/deductions; soft amber for "needs review".
- Typography: Geist (via `next/font`) for UI, tabular numbers (`font-variant-numeric: tabular-nums`)
  for every money column.
- Generous spacing, rounded-2xl cards, subtle glass/blur only on overlays (not everywhere).
- Money is the hero: big, clear numbers with small labels.

### Mobile responsive (mandatory)
- Design **mobile-first**; test every screen at 360px, 768px, 1280px.
- Mobile: bottom tab bar for employees (Home, Attendance, Payslips, Sales, Profile); admins get a
  slide-in drawer menu. Desktop: collapsible sidebar.
- Tables become stacked cards on mobile. Touch targets ≥ 44px. Sticky action buttons at the bottom on mobile.

### Animation (Motion)
- Page transitions: fade + slight slide (≤ 250ms).
- Lists and cards: staggered reveal on first load.
- Numbers: **count-up animation** for salary, commission and KPI totals.
- Progress: animated rings/bars for targets, streaks ("🔥 2-month streak") and quarter progress.
- Micro-interactions: button press scale, success checkmark draw, confetti on hitting a target
  (employee view only, once per achievement).
- Rule builder: drag-and-drop blocks with spring physics (`layout` animations).
- Skeleton loaders shimmer; never show blank screens.
- Payroll run: animated step tracker (Draft → Checks → Review → Approved → Locked).
- **Performance rules:** animate only `transform` and `opacity`; keep 60fps on mid-range Android;
  respect `prefers-reduced-motion` (disable non-essential motion); lazy-load heavy components.
- Put reusable animation wrappers in `src/components/motion/` and reuse them; don't hand-write
  one-off animations everywhere.

Use the frontend-design skill / guidance when building new screens. Avoid generic template looks.

---

## 8. Core data model (MongoDB collections)

All tenant collections include `companyId`, `createdAt`, `updatedAt`, `createdBy`.

- `users`, `accounts`, `sessions`, `verificationTokens` (Auth.js)
- `companies`: name, slug, state(s), PF/ESI registration flags, payroll settings (rounding, pay day, cycle), plan/subscription
- `memberships`: userId ↔ companyId ↔ role
- `branches`, `departments`, `designations`
- `employees`: personal info, joining date, branch, manager, status, bank (encrypted), PAN (encrypted), UAN, ESI no., tax regime, salaryPlanId
- `documents`: employee docs (S3 keys, type, verified)
- `shifts`, `attendance` (per day), `holidays`, `leavePolicies`, `leaveBalances`, `leaveRequests`
- `salaryComponents`: basic, HRA, allowances, deductions (type, taxable?, counts as "wages" for labour code?)
- `salaryPlans` (+ versions): list of components and rules, effectiveFrom
- `commissionRules` (+ versions): JSON rule definitions (see §9), effectiveFrom
- `products`: sellable items with category (for product-wise commission)
- `salesEntries`: employeeId(s) + split %, product, value, quantity, saleDate, paymentReceivedDate, status (pending/approved/cancelled/returned), source (manual/import/integration)
- `performanceSnapshots`: one **locked** row per employee per month (units, value, target, targetHit, level, streakCount, quarterToDate)
- `adjustments`: arrears, clawbacks, one-off bonuses/deductions, with reason and source month
- `payrollRuns`: month, status (draft/checks/review/approved/locked), totals, anomaly results
- `payslips`: full line-by-line breakdown + explanation trace (which rule produced each line)
- `statutoryConfig`: rates, ceilings, state slabs with effectiveFrom, verified flag
- `separations`: resignation, last working day, F&F calculation, status
- `investmentDeclarations`, `investmentProofs`
- `jobs`, `candidates`, `applications`, `interviews`, `offers` (recruitment)
- `disputes`: employee queries on commission/payslip
- `auditLogs`, `notifications`

---

## 9. Salary & commission rules engine (the heart of the product)

### Monthly calculation order
1. Collect approved sales for the month (and payment-received status if the rule needs it)
2. Apply cancellations/returns → create clawback adjustments
3. Load performance history (locked snapshots) + running counters
4. Calculate fixed components (pro-rated for joining/leaving/LOP days)
5. Calculate commission (rules active for that month)
6. Calculate history-based bonuses (streaks, growth, averages, quarterly, levels)
7. Apply caps, add adjustments/arrears
8. Compute gross → labour-code "wages" (50% rule check) → PF, ESI, PT, LWF, TDS
9. Net pay + an **explanation trace** for every line
10. On lock: write payslips + performance snapshot + update counters (in one transaction)

### Rule types to support
- **Fixed:** amount, or % of another component (e.g. HRA = 40% of basic)
- **Per unit:** ₹X per item sold (optionally per product/category)
- **Percentage of sale value**
- **Slabs:** with mode `whole` (all units at the reached slab rate) or `stepped` (each band at its own rate)
- **Target gate:** pay only if target met, or only on units above target
- **Bonus:** if condition then amount (e.g. units ≥ 30 → ₹5,000)
- **Cap / floor:** max or min commission per month
- **Split sales:** commission divided by split %
- **Manager override:** % or ₹ per unit sold by their team
- **Payout timing:** on sale date or on payment received
- **History-based conditions** (read from locked snapshots):
  - `lastMonth(metric)`, `avg(metric, n)`, `sum(metric, period)`, `streak(condition)`,
    `growthVsLastMonth(metric)`, `quarterToDate(metric)`, `currentLevel`
  - Catch-up: carry a shortfall forward and pay it when made up
  - Levels (e.g. Silver/Gold/Platinum) with promote/demote conditions
  - Rank-based (top performer of a period)

### Per-rule settings for messy real life
- New joiners: eligible after N months / use available months only
- Approved long leave: skip month or break streak
- Mid-month joining: pro-rate target by days worked
- Branch transfer: history follows employee (default) or resets
- Returns affecting a past month: recalculate & create arrears, or ignore for bonuses
- Whether commission counts as "wages" for the labour-code 50% calculation: configurable, default
  set after CA confirmation

### Rule format
Rules are JSON objects validated by Zod (`src/lib/rules-engine/schema.ts`), e.g.:

```json
{
  "id": "rule_bike_slabs",
  "type": "slab",
  "metric": "units",
  "filter": { "productCategory": "motorcycle" },
  "mode": "stepped",
  "slabs": [
    { "from": 1, "to": 10, "ratePaise": 30000 },
    { "from": 11, "to": 20, "ratePaise": 50000 },
    { "from": 21, "to": null, "ratePaise": 80000 }
  ],
  "condition": { "gte": [{ "streak": { "targetHit": true } }, 0] },
  "capPaise": 5000000,
  "payoutOn": "paymentReceived",
  "effectiveFrom": "2027-01-01"
}
```

### Simulator
Every rule/plan has a **"What if?" simulator**: enter sample sales and history, and see the full payslip
instantly. Also a **change-impact preview**: "This change affects 18 employees: +₹42,300 total this month."

---

## 10. AI features (and their limits)

All AI calls go through `src/lib/ai/`. Every AI output is parsed with a Zod schema; on failure, show a
friendly fallback, never raw model text in critical flows.

1. **Plain-language → rule draft:** HR types "₹500 per bike up to 10, then ₹800, only after payment".
   AI returns rule JSON → shown as blocks + simulator preview → **HR must confirm** before saving.
2. **Pre-payroll anomaly checks:** deterministic checks first (salary jump > X%, duplicate bank
   accounts, paid days vs attendance mismatch, missing PAN/UAN, commission 5× usual); AI writes the
   human-readable summary.
3. **Payslip & commission explainer:** employee asks "why was ₹2,300 cut?" in English/Hindi/Punjabi;
   AI answers **only from that employee's explanation trace**. Never shows other employees' data.
4. **Policy Q&A:** answers from the company's uploaded handbook only, with a citation to the section.
5. **Investment proof reader:** extracts fields from rent receipts/insurance docs, flags doubtful ones
   for human review.
6. **Recruitment:** resume parsing + match score against the job's must-have skills. Score only on
   skills/experience. **Never use name, gender, age, religion, caste, photo, college prestige or
   career gaps as ranking signals.** A human always makes the final decision.
7. **Rule-change impact explainer** for HR.

Log AI usage per company (tokens/cost) for subscription limits.

---

## 11. BUILD ROADMAP (priority order)

Rule of thumb: build the **money engine** before the nice extras. MVP = Phases 0–5, enough to
pilot with one dealership.

Work one phase at a time. For each feature: plan (Claude Code plan mode) → write tests for engine
logic first → build → `pnpm typecheck && pnpm lint && pnpm test && pnpm build` → tick the box.

### Phase 0: Foundation  ⏱ ~1 week
- [x] Next.js + TS + Tailwind + shadcn/ui + Motion setup, ESLint/Prettier, pnpm scripts
- [x] MongoDB connection (Mongoose, cached for serverless), base model plugin (companyId, timestamps)
- [x] Auth.js: email/password (argon2), Google sign-in, email verification, forgot password
- [x] Company signup flow (create company → become owner), invite members by email
- [x] RBAC + tenant helpers + audit log
- [x] Design system: colors, typography, dark/light, motion wrappers (FadeIn, Stagger, CountUp, PageTransition)
- [x] App shell: sidebar (desktop), drawer + bottom tabs (mobile), animated page transitions
- [x] Seed script with a demo dealership

### Phase 1: Core HR  ⏱ ~1 week
- [ ] Branches, departments, designations
- [ ] Employee directory (search, filters, card view on mobile) + employee profile
- [ ] Employee onboarding link: employee fills own details & uploads docs (S3)
- [ ] Bulk import employees from Excel
- [ ] Employee self-service home (`/me`)

### Phase 2: Attendance & leave  ⏱ ~1–1.5 weeks
- [ ] Shifts & holidays
- [ ] Web check-in/out (with optional geolocation) + manual attendance by manager
- [ ] Attendance import from Excel/biometric export
- [ ] Leave policies, balances, apply/approve flow
- [ ] Monthly attendance summary (paid days, LOP days) feeding payroll

### Phase 3: Payroll engine (fixed pay)  ⏱ ~2 weeks ⭐ critical
- [ ] Money helpers (paise, rounding, ₹ formatting) + tests
- [ ] Salary components & salary plans (with versions)
- [ ] Pure payroll engine: pro-rating, LOP, gross, net, explanation trace
- [ ] Statutory module (config-driven): PF, ESI, PT (state slabs), LWF, TDS (old/new regime basic)
- [ ] Labour-code 50% wage rule checker + salary restructure suggestion
- [ ] Payroll run workflow: Draft → Checks → Review → Approved → Locked (transaction)
- [ ] Payslip PDF + employee payslip view with animated breakdown
- [ ] Bank salary transfer file (CSV) export
- [ ] Golden test suite (≥ 30 hand-verified cases)

### Phase 4: Sales & commission  ⏱ ~2–3 weeks ⭐ our USP
- [ ] Products/categories
- [ ] Sales entry: manual (salesperson submits, manager approves) + Excel/CSV import with mapping
- [ ] Commission rules: per unit, %, slabs (whole/stepped), target gate, product-wise, bonus, cap, split, manager override, payout timing
- [ ] Cancellations/returns → automatic clawback adjustments
- [ ] Visual **rule builder** (drag-and-drop blocks) + "What if?" simulator
- [ ] Commission integrated into payroll run
- [ ] Employee commission statement (every sale listed) + "raise issue" disputes
- [ ] Salesperson dashboard: live earnings, target progress, next-slab nudge

### Phase 5: History-based rules + AI core  ⏱ ~2 weeks
- [ ] Locked monthly performance snapshots + running counters (streak, level, quarter-to-date)
- [ ] History functions: lastMonth, avg, sum, streak, growth, quarterToDate, levels, catch-up, rank
- [ ] Per-rule edge-case settings (new joiners, long leave, mid-month joining, transfers, returns)
- [ ] Arrears engine for past-month corrections
- [ ] Rule-change impact preview
- [ ] AI: plain-language → rule draft (with human confirm)
- [ ] AI: pre-payroll anomaly summary
- [ ] AI: payslip/commission explainer chat (EN/HI/PA)
- [ ] Streak/target UI: progress rings, 🔥 streak badges, confetti on achievement

**🎯 MVP COMPLETE → pilot with first dealership. Fix what they complain about before Phase 6.**

### Phase 6: Exits, tax season & compliance files  ⏱ ~2 weeks
- [ ] Resignation → F&F calculator (leave encashment, gratuity eligibility, notice recovery, pending commission/clawbacks) + settlement letter PDF
- [ ] Investment declarations + proof upload + AI proof reader + HR verification
- [ ] PF ECR file, ESI contribution file, PT reports, TDS 24Q data export, Form 16 Part B data
- [ ] Tally export (salary journal voucher XML)
- [ ] Reports: payroll register, commission register, CTC report, headcount, attrition

### Phase 7: Recruitment (ATS)  ⏱ ~2 weeks
- [ ] Job posts + public careers page per company
- [ ] Application form + resume upload
- [ ] Kanban pipeline (Applied → Screened → Interview → Offer → Joined) with drag animations
- [ ] AI resume parsing + skill-match score (fairness rules in §10)
- [ ] Interview scheduling (manager availability, email reminders)
- [ ] Offer letter generator + offer accept/decline tracking
- [ ] Offer-to-joining tracker with drop-risk alerts (no reply in N days)
- [ ] One-click convert candidate → employee (reuses onboarding link)

### Phase 8: Growth features  ⏱ ongoing
- [ ] Policy Q&A bot (handbook upload)
- [ ] WhatsApp integration (Meta Cloud API): payslip bot, attendance selfie, offer follow-ups
- [ ] AI voice screening calls for candidates (Vapi)
- [ ] Integrations: dealer management systems/CRMs for automatic sales sync
- [ ] Subscription billing (Razorpay), plan limits, usage metering
- [ ] PWA install + push notifications
- [ ] Marketing site with animated product demo

---

## 12. Definition of done (every feature)

- Works and looks great at 360px, 768px and 1280px widths
- Loading, empty and error states designed (with skeletons/animations)
- Zod validation + RBAC check + tenant scoping + audit log where relevant
- Tests for any calculation logic; E2E for main flows
- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` all pass
- Roadmap checkbox ticked in this file

---

## 13. How to work with Claude Code on this repo

- Start each feature in **plan mode**; show the plan before writing code.
- Read this file and relevant existing code before changing anything; follow existing patterns.
- Keep changes small and focused; one feature per branch/commit.
- If a payroll/compliance rule is unclear, **ask the developer instead of guessing**, and mark the
  assumption with `// ASSUMPTION:` in code.
- Never modify locked payroll data, migrations or statutory config without saying so explicitly.
- After finishing a feature, summarise: what was built, how to test it, any assumptions made.
