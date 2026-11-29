-- Abuse protection for public entry points (enquiry form, OTP request, customer lead creation).
-- Keys are HMAC hashes of the IP address / phone / customer id, so no raw identifier is stored here.
-- Only the trusted server path uses this table (no grant to aiec_app); old rows are pruned by housekeeping.
create table rate_limit_hits (
  bucket text not null check (bucket ~ '^[a-zA-Z]{3,40}$'),
  key_hash text not null check (length(key_hash) = 64),
  created_at timestamptz not null default now()
);
create index rate_limit_hits_idx on rate_limit_hits(bucket, key_hash, created_at desc);
