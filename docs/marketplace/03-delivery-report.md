# AIEC Lift Marketplace — Delivery Report (this release)

Date: 24 November 2026. Baseline: `AIEC-PLATFORM-1 @ 5f077d5` (commit `6e14617` in this repository).
Everything below was built **additively**; no existing feature was removed or rewritten.

## 1. Verification actually run

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | 0 errors |
| `npm run lint` | 0 problems |
| `npx tsx scripts/i18n-scan.ts` | 1,295 keys, 0 missing (English, Hindi, Marathi) |
| `npm test` (real PostgreSQL 16) | **100 / 100 passed**: 57 original + 20 engine unit tests + 23 marketplace integration tests |
| `npx next build` | Production build succeeds |
| `node scripts/smoke.mjs` | Every new page returns 200 with no console errors, horizontal overflow or untranslated keys, for Customer (en/hi/mr, desktop and mobile), Super Admin (en/mr), Engineer (hi), Supplier and Partner Admin (en) |
| `node scripts/e2e-shop.mjs` | Real browser: create project → choose package → upgrade an option (price updates) → request quotation → download PDF. Passed, 0 console errors |

## 2. Modules delivered

### Database (Phase 3) — `db/migrations/0005_marketplace.sql`
New tables: `component_categories`, `supplier_products`, `supplier_product_prices`, `lift_packages`,
`package_versions`, `package_slots`, `package_slot_options`, `pricing_rule_versions`,
`compatibility_rule_versions`, `market_project_specs`, `market_site_photos`, `configurations`,
`configuration_items`, `market_quotations`, `market_quotation_versions`, `market_quotation_costs`,
`market_quotation_approvals`, `automation_events`. Additive columns: `companies.marketplace_status`
(+ reason, reviewer), `leads.execution_model`, file kind `SITE_PHOTO`.

Database-level guards (they hold even if application code has a bug):

- Quotation versions, cost build-ups and approvals are immutable (trigger).
- Supplier price amounts can never change; history rows are never deleted.
- Published package versions and their components/options are frozen.
- Active/retired rule parameters are frozen; only one active version of each rule set.
- One standard option per package component; safety components can never be optional or customer-editable (CHECK).
- `selling_before_discount = Σ charges`, `selling = before − discount`, `total = selling + GST` (CHECK).
- Row-level security on every new table. Customers cannot read supplier costs, pricing rules or the internal cost build-up, even with a direct query (tested).
- Idempotency: `automation_events.idempotency_key` is unique.

### Pricing engine (Phase 7) — `src/lib/pricing.ts`
Integer paise, no floating point. Material (per unit / per stop / per metre of travel) + installation
(base + per stop) + zone-specific transport + site work → overhead → margin → discount → GST.
Overhead and margin are applied per line so customer-facing lines add up exactly. Flags
`DISCOUNT_ABOVE_LIMIT` and `MARGIN_BELOW_FLOOR` for owner approval. Rules (including payment
milestones and quotation validity) are versioned in `pricing_rule_versions`.

### Compatibility engine (Phase 7) — `src/lib/compatibility.ts`
GREEN / YELLOW / RED across: missing or undeclared measurements, rated load vs passengers, package
eligibility, product/supplier eligibility, mandatory and safety components, motor load/speed/power vs
supply, controller stops/speed/drive, cabin vs shaft width/depth and load, door widths (incl.
accessibility), pit/overhead by speed band (reduced = YELLOW, below reduced minimum = RED), safety
component ratings. Parameters are versioned in `compatibility_rule_versions`.

### Services
| File | Responsibility |
| --- | --- |
| `src/server/services/catalogue.ts` | Supplier products, prices (with >25% change flag), stock; AIEC approval of supplier, product and price separately |
| `src/server/services/packages.ts` | Package drafts, components, options, publish/retire |
| `src/server/services/rules.ts` | Pricing and engineering rule drafts and activation |
| `src/server/services/market-engine.ts` | Loads spec (survey overrides declared), costs and rules; runs both engines; customer-safe projection |
| `src/server/services/shop.ts` | Customer project creation (reuses the CRM lead), specification, catalogue, cart, comparison |
| `src/server/services/market-quotes.ts` | Immutable quotation versions, engineering and owner decisions, acceptance with execution model, expiry |
| `src/server/services/market-admin.ts` | Marketplace KPIs and exception queue; housekeeping sweep |
| `src/server/services/automation.ts` | Idempotent event log |
| `src/server/services/quotation-pdf.ts` + `src/app/api/market/quotations/[id]/pdf` | Downloadable PDF from the snapshot |

### Screens (Phases 4–6, 8, 9, 11), all in English, Hindi and Marathi
- Customer: `/customer/shop` (dashboard), `/customer/shop/new` (building + requirements + photos),
  `/customer/shop/projects/[id]`, `…/packages` (catalogue), `…/compare`, `/customer/shop/cart/[id]`
  (customisation, supplier options, smart cart, sticky mobile total), `/customer/shop/quotations/[id]`
  (quotation, PDF, accept with execution model, decline). A banner on `/customer` links to the shop.
- Admin: `/admin/marketplace` (KPIs + exception queue), `…/catalogue`, `…/packages`, `…/packages/[id]`
  (editor), `…/rules`, `…/quotations`, `…/quotations/[id]` (internal costs, engineering decision with
  per-finding acknowledgement, owner approval, re-issue with discount, version PDFs, automation log).
- Supplier: `/partner/marketplace` (products with technical data per category, prices, stock, history).

### New role and permissions
Role `ENGINEER` (authorised lift engineer). Permissions: `market.view`, `market.quote`,
`catalogue.approve`, `package.manage`, `pricing.manage`, `pricing.approve` (owner only by default),
`engineering.approve`. Super Admin holds all; Operations Manager holds all except `pricing.approve`
and `engineering.approve`.

## 3. Tests added
`tests/marketplace.unit.test.ts` (20) and `tests/marketplace.integration.test.ts` (23) cover brief
section 17 items 2–13, 18, 19 and the extra cases: project creation, package selection,
customisation and locked safety components, cart arithmetic, supplier options, compatibility
(GREEN/YELLOW/RED), quotation generation and versioning, **price-change protection**, **discount
approval**, **supplier suspension**, unauthorised access (customer, supplier, ops vs owner,
non-engineer), audit logging, **concurrent duplicate requests**, incorrect supplier pricing (jump
flag, zero price), incompatible combinations, **expired quotation**, database immutability.
Payment verification, refunds, commission, offline sync and partner licence expiry remain covered
by the original suite.

## 3a. Release 2 — AIEC Contract execution chain (brief sections 10, 12, 14)

Migration `db/migrations/0006_aiec_contract.sql`, service `src/server/services/aiec-contract.ts`,
route `src/app/api/webhooks/razorpay/route.ts`, component `src/components/market/aiec-finance.tsx`.

| Step | Behaviour |
| --- | --- |
| Order | From an ACCEPTED quotation with `AIEC_CONTRACT`, staff (`order.manage` + `market.quote`) choose an active, licensed, insured partner serving the zone and set the partner payout. The payout may not exceed selling price − material cost. The lead moves `SURVEY_COMPLETED → ORDER_PENDING`. One live order per quotation. |
| Confirmation | Same checklist and capacity lock as Marketplace orders; the commission gate is replaced by "partner payout agreed". Milestones are frozen from the quotation snapshot; partner payouts are created per milestone (paise-exact). No commission applies. |
| Partner decline | The customer's contract with AIEC stands; staff engage another partner. |
| Invoices | One GST invoice per milestone (taxable value + GST at the quotation rate). Amounts are immutable; an invoice without payments can be cancelled with a reason. |
| Payments | Recorded by finance or reported by the customer (UTR). Only a **different** finance user can verify (maker-checker) — or a signed Razorpay webhook. Over-payment is refused. |
| Refunds | Against verified payments, append-only, with a reason; invoice status recalculated. |
| Partner payouts | Owner-only (`payout.approve`): approve after the milestone is completed, with no open high/critical defects and no stop-work; mark paid with a bank reference; hold with a reason. |
| Partners | Cannot record customer collections on AIEC projects; see their payouts and the order scope, never the package quotation, AIEC invoices or customer payments. |
| Razorpay | `POST /api/webhooks/razorpay` verifies `X-Razorpay-Signature`, records `payment.captured` against the invoice in `notes.invoice_id`, ignores replays, sends overpayments to manual review, and returns 503 until `RAZORPAY_WEBHOOK_SECRET` is set. Creating payment links/orders needs API keys after merchant onboarding (not built). |

Tests: 12 new integration tests (34 marketplace integration tests in total).

## 3b. Release 3 — fresh frontend and supplier purchase orders

- **Design system:** default theme "AIEC Navy & Gold" (white, deep navy, metallic silver, subtle gold); navy sidebar on desktop, native-style bottom tab bar with a "More" sheet on phones; installable web app.
- **Storefront:** new shop-first public page (`src/components/site/storefront.tsx`) with live package cards, journey, customise-vs-locked safety, engineering checks, execution models, supplier/partner sign-up and FAQ, in English, Hindi and Marathi. Customers land on the lift shop after sign-in.
- **Trilingual package texts:** Hindi and Marathi package titles, summaries, features and exclusions (migration 0007), edited in the package editor, English fallback.
- **Supplier purchase orders (brief section 8):** one PO per supplier from the costs frozen in the accepted quotation (migration 0008, `supplier-orders.ts`); supplier acknowledges with an expected date and dispatches with a reference (operations notified); AIEC marks delivery; the owner records supplier payments (never above the PO); supplier ledger page. PO amounts and lines are immutable.
- **Fix:** automation events are now recorded through the trusted `app.emit_event()` function; previously an event triggered by a supplier or partner session would have been refused by row-level security.

Tests: 115 / 115 (3 new purchase-order integration tests, 1 new unit test).

## 3c. Release 4 — owner escalations and supplier performance

- Exception queue now escalates **overdue AIEC customer invoices** and **late supplier deliveries** (brief section 12).
- **Supplier performance score** (brief section 8): advisory 0–100 from AIEC records — acknowledgement within 48 hours (30%), on-time delivery against the supplier's own promised date (50%), accepted price submissions (20%); weights re-normalise when a part has no data; at least 3 events before a score is shown. Visible to the supplier and in admin (migration 0009 records the acknowledgement time).
- Marathi payment terminology made consistent ("पेमेंट", partner payouts "भागीदार पेमेंट", invoices "बिल").

Tests: 117 / 117.

## 3d. Release 5 — supplier requests for quotation (brief section 8)

- Migration `0010_supplier_rfq.sql`: `supplier_rfqs` and `supplier_rfq_invites` (one row per invited supplier, unique per RFQ), RLS so a supplier reads an RFQ only when invited and reads or answers only its own invitation, and trigger `app.guard_rfq_invite()` so a supplier can never set an award status, even with a direct update.
- Service `src/server/services/supplier-rfq.ts`: `createRfq` (`catalogue.approve`; only active, approved / preferred suppliers; due date not in the past), `respondRfq` (supplier quotes unit price, delivery days and validity, or declines; can revise until the due date), `decideRfq` (award one quoted, still-valid supplier, others become "not awarded"; or close without award; reason required), list functions. Suppliers are notified at invitation and decision.
- An award is a sourcing decision only. It does not change catalogue prices: the supplier still submits the price through the price-approval flow.
- Screens: `/admin/marketplace/rfqs` (create, compare with the lowest quote marked, award / close) and `/partner/rfqs` (supplier-only nav item), in English, Hindi and Marathi. The demo seed has one open RFQ (one supplier quoted, the demo supplier login still to answer).
- Tests: 5 integration tests (eligibility, due dates, supplier isolation, self-award blocked, award / close flow). Total 122 / 122. Browser flow (supplier quotes → owner awards → supplier sees "Awarded") checked with screenshots.

## 3e. Release 6 — accounting / GST exports (brief sections 12, 14)

- Screen `/admin/marketplace/accounting` and route `GET /api/market/exports?kind=&from=&to=` (session required, never cached). Four CSV ledgers for the chartered accountant: **sales invoices** (taxable value, GST rate, CGST / SGST / IGST, place of supply from the project zone, cancelled invoices included), **receipts and refunds** (verified payments; refunds negative), **supplier payments** (with supplier GSTIN) and **paid partner payouts** (with partner GSTIN).
- Permissions: sales and receipts need `payment.reconcile`; supplier and partner ledgers need `payout.approve` (owner). Range at most one year. Every download is written to the audit log.
- GST split is never guessed: new setting **AIEC GST registration state** (empty by default). Until it is set, the CGST / SGST / IGST columns stay empty and the screen says so. Same state → CGST + SGST (odd paisa to SGST, heads always add up); other state → IGST.
- CSV is UTF-8 with BOM (Hindi / Marathi names open correctly in spreadsheets), headers in the reader's language, and text cells starting with `= + - @` are neutralised against formula injection (`src/lib/csv.ts`).
- Customer GSTINs are not collected, so all sales invoices are B2C; stated on the screen.
- Tests: 2 unit + 4 integration (128 total). Browser download of all four ledgers checked; anonymous request refused (added to `npm run probe`).

## 3f. Release 7 — customer GSTIN and B2B invoices

- Migration `0011_customer_gstin.sql`: customers may store a legal billing name, GSTIN (shape checked in the database) and billing address; AIEC invoices get `buyer_name`, `buyer_gstin`, `buyer_address`, copied at issue time and frozen by the existing invoice guard, so a later profile change never alters an issued invoice.
- `isValidGstin` (`src/lib/gst.ts`): state code, PAN shape, "Z" and the mod-36 check character; checked against two published sample GSTINs. A GSTIN requires the registered name and address.
- Customers maintain the details themselves on **Profile → GST billing details**; staff do not edit a buyer's tax identity (corrections go through the existing data-rights request).
- The GSTIN appears on the invoice in the staff finance view and the customer's billing list; the sales export now has **Supply type (B2B / B2C)**, buyer GSTIN and billing address.
- Shared form fix: error / success messages in two-column forms now span the full row instead of pushing the first field aside.
- Tests: GSTIN unit test, 2 integration tests (131 total). Browser: invalid GSTIN rejected in Marathi / Hindi, valid one saved, GSTIN shown on a newly issued invoice.

## 3g. Release 8 — rate limits on public entry points

- Migration `0012_rate_limits.sql` and `src/server/rate-limit.ts`: database-backed rolling-window limits. Keys are HMAC hashes (IP, phone or customer id), never raw values; an advisory lock serialises parallel requests; each hit is committed in its own transaction; housekeeping prunes rows older than two days.
- Limits: public enquiry form 10 per hour per client IP; OTP requests 20 per hour per IP (in addition to the existing 5 per 15 minutes per phone); public enquiries 5 per day per phone; leads / lift-shop projects 10 per day per signed-in customer. Staff entry is never limited.
- Client IP comes from `X-Forwarded-For` counted from the end by `TRUSTED_PROXY_HOPS` (default 1), because the client can forge the start of that header. With no header (direct connection) IP limits are skipped rather than lumping everyone together.
- New error `RATE_LIMITED` in English, Hindi and Marathi.
- Tests: 3 integration tests (134 total), including 30 parallel requests → exactly 20 accepted. Browser: the 11th enquiry from one IP is refused with the Hindi message and no lead is created.

## 3h. Release 9 — licensed partner bidding for AIEC Contract execution (brief section 9)

- Migration `0013_execution_bids.sql`: `aiec_bid_requests` (one open round per quotation) and `aiec_execution_bids` (one row per invited partner); RLS so a partner reads only rounds it is invited to and only its own bid; trigger blocks a partner from awarding itself; security-definer `app.execution_bid_job()` gives invited partners a **price-free job summary** (package, lift specification, components without prices, zone and city) and nothing to anyone else. No customer name, address, selling price or AIEC cost reaches partners.
- Service `execution-bids.ts`: staff (`order.manage` + `market.quote`) open a round for an accepted AIEC Contract quotation and invite only eligible partners (active, licensed, insured, serving the zone); partners bid a price and start time or decline until the due date; staff award one bid **within the no-loss budget** (selling price minus material cost, never shown to partners) after re-checking the partner is fit for work, or close the round. All invited partners are notified.
- Order creation is bound to the award: while a round is open no order can be created (`BIDDING_OPEN`); after an award the order must use the awarded partner and payout (`BID_AWARD_MISMATCH`); the order form pre-fills and locks both, and pre-fills the scope. If the awarded partner later declines the order, the award stops binding and a new round can be run. Direct engagement without bidding remains possible.
- Screens: bidding section on `/admin/marketplace/quotations/[id]`; partner page `/partner/bids` ("Execution bids"), all in English, Hindi and Marathi. Demo seed has one open round (partner B has bid, the demo partner A login still to answer).
- Automation log entries are now shown with translated labels (`e.automationEvent`) instead of raw codes.
- Tests: 4 integration tests (138 total). Browser: partner A bids → owner awards → order form locked to that partner and payout; partner sees "Awarded".

## 3i. Release 10 — quotation PDF in English, Hindi and Marathi

- `quotation-pdf.ts` now embeds **Noto Sans Devanagari** (SIL Open Font License 1.1, `assets/fonts/OFL.txt`) through `@pdf-lib/fontkit`, whose OpenType Indic shaper handles matra reordering, conjuncts and reph. One font covers Devanagari, Latin and **₹**, so the old "Rs." / Helvetica fallback is gone. Fonts are subset into each file.
- The PDF follows the reader's language (`?lang=en|hi|mr` overrides; file name gets `-hi` / `-mr`). All labels come from the dictionaries (`mk.pdf.*` plus the on-screen quotation labels); owner-entered package title and exclusions use their Hindi / Marathi columns; supplier product names and owner milestone names are shown as entered. Footer carries "page X of Y".
- `findingText` moved to `src/lib/finding-text.ts` so the screens and the PDF share it. vitest aliases `server-only` to a stub so server modules can be tested.
- Tests: PDF renders in all three languages with only the embedded Devanagari font (139 total). Visual check of rendered pages in all three languages.

## 3j. Release 11 — hosting-ready deployment

- `Dockerfile` (Node 22, runs as `node`, health check), `scripts/docker-start.sh` (migrations on every start, idempotent; optional one-time demo seed that only runs in sandbox mode on an empty database), `GET /api/health` (DB reachability, no data), `docker-compose.yml` with PostgreSQL 16, Caddy reverse proxy with automatic HTTPS (`deploy/Caddyfile`) and an hourly housekeeping job, `deploy/.env.production.example`, guide `docs/deployment.md` (first start, demo vs real mode, backups and restore, updates, managed platforms).
- `.gitignore` now ignores every `.env.*` file except the two examples, so production secrets cannot be committed.
- Verified locally with Docker: image build, first boot on an empty database, restart without re-seeding, health through the proxy, browser smoke for all roles, offline e2e, shop e2e with PDF, security probe (now also checks `/api/health`), housekeeping accepted with the secret and refused (403) without.
- Not done: creating the actual server, domain and database (needs the owner's hosting account and a cost decision).

## 4. Remaining limitations (honest list)
1. **AIEC Contract chain**, supplier purchase orders, supplier RFQs and CSV accounting exports are built (above). Not built: direct push to accounting software (Tally / Zoho); GSTINs are format- and checksum-validated but not verified against the GST portal.
2. **Razorpay** checkout (payment links / orders API) needs merchant keys; only the signed webhook is implemented.
3. **Supplier RFQs** are manual: AIEC picks the suppliers to invite; there is no automatic reminder before the due date.
4. **Partner bidding** compares price and start time; partner quality (grade, performance) is shown to staff but is not scored automatically.
5. **Automation retry worker:** events are recorded with status, attempts and idempotency. Today every automated step runs inside its own database transaction and there is no outbound integration yet, so nothing can fail asynchronously; a retry worker is deliberately deferred until the first real outbound integration (SMS / WhatsApp / payment links) exists, to avoid a dummy component.
6. **PDF text** follows the reader's language; supplier product names and payment-milestone names are printed as entered (English in the demo data).
7. **Rate limiting** covers the public enquiry form, OTP requests and customer lead creation; authenticated staff APIs are not limited.
8. **Engineering defaults are a draft.** `DEFAULT_COMPAT_PARAMS` (68 kg/person, clearances, pit/overhead bands, 900 mm accessible door, 3.7 kW three-phase threshold) must be confirmed by AIEC's authorised engineer before activation.

## 5. Configuration required before production
1. Owner creates and activates a **pricing rule version** (`/admin/marketplace/rules`). Until then customers see "price on request".
2. An authorised engineer reviews and activates the **compatibility rules** (version 1 ships as a draft).
3. Approve real **suppliers** (after KYC), their **products** and **prices**, then build and publish the four **packages**.
4. Assign the `ENGINEER` role to the authorised engineer (`/admin/users`).
5. Confirm the GST classification and rate with AIEC's CA (18% is a configurable value, not advice).
6. Keep scheduling `POST /api/jobs/housekeeping` daily; it now also expires package quotations.
7. Do **not** run `scripts/seed.ts` in production (all marketplace demo data is fictional and flagged `is_demo`).
