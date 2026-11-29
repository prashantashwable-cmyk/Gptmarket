-- B2B invoicing: a customer (builder, society, company) may give its legal billing name, GSTIN and
-- billing address. AIEC invoices copy them at issue time; the invoice guard (0006) then freezes them,
-- so a later profile change never alters an issued invoice.
alter table customers
  add column billing_name text check (billing_name is null or length(billing_name) between 2 and 200),
  add column gstin text check (gstin is null or gstin ~ '^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  add column billing_address text check (billing_address is null or length(billing_address) between 5 and 500),
  add column billing_updated_at timestamptz;

alter table customer_invoices
  add column buyer_name text,
  add column buyer_gstin text,
  add column buyer_address text;
