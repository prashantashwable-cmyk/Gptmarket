# AIEC National Elevator Marketplace — working notes for Claude Code

Read `AGENTS.md` too (Next.js 16 has breaking changes; check `node_modules/next/dist/docs/` before using a framework API).
The product specification is `AIEC_National_Elevator_Marketplace_Claude_Code_Master_Specification_EN.md`.

## Standing instructions from the owner
1. Make no mistakes; verify every build.
2. Do not ask questions; take the best decision and state it.
3. Take screenshots and test each build (`scripts/shot.mjs`, `scripts/smoke.mjs`) and look at the images.
4. Everything user-facing must exist in English, Hindi and Marathi.
5. Frontend first, then the rest.
6. Never fabricate licences, approvals, payments, lender status, testimonials or customer logos. Sandbox adapters must stay labelled.

## Stack and layout
- Next.js 16 (App Router) + React 19 + Tailwind 4, TypeScript 5.9, PostgreSQL via `pg`, zod 4, vitest.
- `src/app/` pages: public (`/`, `/enquiry`, `/login`, `/privacy`, `/design`), workspaces `/admin`, `/partner`, `/customer`, `/tech`, `/onboarding/partner`, chooser `/app`.
- `src/app/actions/app.ts` — all server actions (thin: zod schema → service). `src/server/action.ts` runs them.
- `src/server/services/*.ts` — ALL business rules, permission checks, audit and notifications. Pages and API routes never contain rules.
- `src/server/db.ts` — `withCtx(ctx, fn)` runs as DB role `aiec_app` with tenant claims (RLS applies); `withSystem(fn)` is the trusted path. One connection runs statements serially.
- `src/server/ctx.ts` — session context, `can()`, `requirePerm()`. `src/lib/permissions.ts` — permission codes and default role map (DB is the runtime source).
- `src/lib/` pure logic: `state.ts` (state machines), `commission.ts` (integer paise), `matching.ts`, `duplicates.ts`, `sla.ts`, `validation.ts`, `themes.ts`.
- `db/migrations/*.sql` — schema, RLS, functions. `scripts/migrate.ts` applies them and syncs reference data. `scripts/seed.ts` builds demo data through the real services.
- `src/components/ui` (primitives + `form.tsx` ActionForm), `src/components/views` (shared screens), `src/components/shell`, `src/components/tech` (offline queue UI).
- `src/proxy.ts` sets the per-request Content-Security-Policy nonce; every page must stay dynamically rendered (the root layout reads cookies, so it is). Do not add inline scripts, inline event handlers or statically generated pages without checking `npm run probe` and the smoke script (CSP violations show up as console errors).
- GitHub Pages cannot run the app (needs Node + PostgreSQL). `.github/workflows/pages.yml` publishes only a static preview of the public pages (`scripts/pages-preview.mjs`, checked by `scripts/pages-check.mjs`); do not present it as the application.
- API: `src/app/api/[...path]/route.ts` (spec 11.5 routes), `/api/files/[id]`, `/api/tech/sync`, `/api/webhooks/reconciliation`, `/api/jobs/housekeeping`.

## i18n rules
- Dictionaries: `src/i18n/messages/{en,hi,mr}/{core,enums,app}.ts`. English is the type source; the compiler rejects a missing key in Hindi/Marathi.
- Use `t('ns.key')`; enum labels are `e.<group>.<VALUE>`; errors are `err.<CODE>` (every `AppError` code needs one); notifications are `n.<TYPE>`.
- `npx tsx scripts/i18n-scan.ts` must report `0 missing`.
- The browser gets only the active language and only `CLIENT_NAMESPACES` (`src/i18n/index.ts`, passed by the root layout). Client components must
  import from `@/i18n/translate`, `@/i18n/config` or `@/i18n/client`, never values from `@/i18n` (that pulls all three dictionaries into the bundle).
  A client component using a new namespace must add it to `CLIENT_NAMESPACES` (a unit test enforces this). Amounts always use `formatINR` (Indian grouping, Latin digits).

## Design / themes
- All colours, radii and fonts are tokens. Themes live in `src/lib/themes.ts`; `DEFAULT_THEME = 'aiec'` (owner's brief: deep navy, metallic silver, subtle gold). Change that one constant to switch.
- App shell: navy sidebar on desktop; on phones a bottom tab bar (`src/components/shell/bottom-nav.tsx`, items flagged `tab: true` in `nav.ts`, max 4 + "More" sheet with the language switcher). Fixed bottom bars on pages must sit at `bottom-16` on mobile.
- Public storefront: `src/app/page.tsx` + `src/components/site/storefront.tsx`, strings in `src/i18n/messages/*/store.ts`; package cards read live published packages (never hard-coded features or prices).
- Owner-entered package texts have `_hi` / `_mr` columns (migration 0007); render them with `localized(row, field, locale)` from `src/lib/localized.ts` (falls back to English). Supplier-entered product names are shown as typed.
- Links: import `Link` from `@/components/ui/app-link` (prefetch off by default; every page is dynamic, so viewport prefetch costs a server render
  per visible link). Workspaces have `loading.tsx` skeletons and menu items show a pending spinner (`link-pending.tsx`).
- Shortcut links (dashboard tiles, back links, links to other records, notification links) must pass `canOpen(portal, ctx, href)` from
  `src/components/shell/nav.ts` (same rules as the menu), otherwise render plain text. Lead / survey notifications pass `{ leadId }` to
  `notifyPermission` so only staff who can open the lead are notified. `npm run crawl <ROLE>` follows every visible link and reports dead ones.
- Use token classes (`bg-surface`, `text-on-brand`, `bg-sidebar`, `bg-ink`, `brand-*`, `accent-*`, `slate-*`), never raw `bg-white` or hex colours.
- Earlier design options are in `docs/design-options/`; gallery at `/design` (sandbox only).

## Commands
```
service postgresql start                      # local Postgres (db aiec / aiec_test, user aiec:aiec)
npx tsx scripts/migrate.ts --reset && npx tsx scripts/seed.ts
npx tsc --noEmit && npx tsx scripts/i18n-scan.ts
npx next build && PORT=3000 npx next start
node scripts/smoke.mjs <ROLE> <en|hi|mr> <outDir|-> [paths...]   # ROLE = demo role, e.g. SUPER_ADMIN, PARTNER_ADMIN, CUSTOMER, TECHNICIAN; no paths = every nav link
LOCALES=en,hi,mr node scripts/shot.mjs <outDir> name=/path [name=/path@mobile]
node scripts/crawl.mjs <ROLE> [maxPages]                       # follow every link a role can see; 0 problems expected for all 13 demo roles
```
Demo sign-in buttons on `/login` exist only when `AUTH_SANDBOX=true`.

## Status (update this section as work proceeds)
Done: schema + RLS, all services, demo seed, public site, theme system and 10 design options, all admin / partner / customer
screens, technician offline app, REST API, full en/hi/mr dictionaries, browser smoke for four roles in three languages,
offline e2e (`npm run e2e`), security probe (`npm run probe`, takes `BASE_URL`), vitest suite (`tests/unit.test.ts`, `tests/integration.test.ts` - 57 tests, needs Postgres; marketplace suites in `tests/marketplace.*.test.ts`),
lint clean, README, `docs/` and CI workflow, scheduled reminders (`src/server/services/reminders.ts`, run by `/api/jobs/housekeeping`).

Before every push run: `npx tsc --noEmit && npm run lint && npx tsx scripts/i18n-scan.ts && npm test && npx next build`.
`npm test` wipes `TEST_DATABASE_URL`. `npm run e2e` needs freshly seeded demo data and a running server.

Lift marketplace (added on top, see `docs/marketplace/03-delivery-report.md`): migration `0005_marketplace.sql`, engines `src/lib/pricing.ts` and
`src/lib/compatibility.ts`, services `catalogue`, `packages`, `rules`, `market-engine`, `shop`, `market-quotes`, `market-admin`, `automation`, `quotation-pdf`,
actions `src/app/actions/market.ts`, screens `/customer/shop/*`, `/admin/marketplace/*`, `/partner/marketplace`, dictionaries `src/i18n/messages/*/market.ts`.
Supplier costs and pricing rules are read only on the trusted path (`market-engine.ts`); never return them to customers.
AIEC Contract chain: migration `0006_aiec_contract.sql`, service `aiec-contract.ts` (orders from accepted quotations, invoices, maker-checker payments,
refunds, owner-only partner payouts, Razorpay webhook awaiting `RAZORPAY_WEBHOOK_SECRET`). `orders.execution_model` separates the two models; partners read
AIEC order scope only via `app.aiec_order_scope()`.
Supplier purchase orders: migration `0008_supplier_orders.sql`, service `supplier-orders.ts` (POs from frozen quotation costs, supplier acknowledge/dispatch,
AIEC delivery, owner-only supplier payments, supplier ledger at `/partner/supplier-orders`). Events go through `app.emit_event()` (RLS needs read access for
INSERT ... ON CONFLICT, so never insert into automation_events directly from a tenant transaction).
Supplier performance score: `src/lib/supplier-score.ts` (advisory; 48 h acknowledgement, on-time delivery, accepted prices; needs 3+ events), shown to the
supplier and in admin. Exception queue also escalates late supplier deliveries and overdue AIEC invoices.
Supplier RFQs: migration `0010_supplier_rfq.sql`, service `supplier-rfq.ts` (staff create / award / close, supplier quotes only its own invite; trigger blocks
self-award; an award never changes catalogue prices), screens `/admin/marketplace/rfqs`, `/partner/rfqs`. Tests now 122.
Accounting exports: `/admin/marketplace/accounting`, `GET /api/market/exports`, service `accounting-export.ts`, `src/lib/csv.ts` (formula-injection safe),
`src/lib/gst.ts` (split only when setting `gst_registration_state` is set; `isValidGstin`). Customer GSTIN: migration 0011, Profile → GST billing details,
buyer details frozen on the invoice at issue (B2B / B2C in the export).
Rate limits: migration 0012, `src/server/rate-limit.ts` (`enforceRateLimit(bucket, key)`; HMAC-hashed keys; IP via `clientIp()` and `TRUSTED_PROXY_HOPS`),
used in `createLead` and the public actions.
Partner bidding: migration 0013, service `execution-bids.ts` (rounds on accepted AIEC quotations; partners see only `app.execution_bid_job()`,
price-free; award within no-loss budget binds `createAiecOrder` via `bindingAward`), screens on the admin quotation page and `/partner/bids`.
Quotation PDF: trilingual via `assets/fonts/NotoSansDevanagari-*.ttf` (OFL) + `@pdf-lib/fontkit` (needs `regenerator-runtime`); `renderQuotationPdf(q, v, approvals, t, locale)`,
`?lang=` on the PDF route. Keep `assets/fonts` in any deployment image. Tests now 139.
Hosting: `Dockerfile` (migrations on start via `scripts/docker-start.sh`, optional `SEED_DEMO_IF_EMPTY` → `scripts/seed-if-empty.ts`, `/api/health`),
`docker-compose.yml` (Postgres 16, app, Caddy `deploy/Caddyfile`, hourly housekeeping), guide `docs/deployment.md`. Build here with
`docker build --network host --build-arg HTTPS_PROXY=$HTTPS_PROXY --secret id=extra_ca,src=/root/.ccr/ca-bundle.crt .` (start `dockerd` first).
Next: Razorpay checkout (after merchant onboarding); automation retry worker only once a real outbound integration exists.

Open items (need the owner, not code): see README "Before going live" and `docs/compliance-register.md`.
Not built: real SMS / WhatsApp / lender / payment / e-sign / maps integrations, PostGIS, native mobile apps, object storage. Not deployed yet (stack ready).

## Git
Repository `Gptmarket`, branch `ccr-65a1f96e-irtczp`. Commit and push after each verified stage. Do not put model names in commits or PR text.
