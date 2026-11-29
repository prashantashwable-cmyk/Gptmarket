-- Licensed partner bidding for AIEC Contract execution (brief section 9). AIEC invites eligible partners
-- to bid a payout and start time for an accepted AIEC Contract quotation. Partners see the job
-- specification only (no customer identity, address, selling price or AIEC cost); AIEC awards one bid,
-- whose amount must stay within the no-loss budget, and then creates the order as before.
create sequence aiec_bid_no_seq;
create table aiec_bid_requests (
  id uuid primary key default gen_random_uuid(),
  bid_number text not null unique default app.next_no('EB', 'aiec_bid_no_seq'),
  quotation_id uuid not null references market_quotations(id),
  scope_note text not null check (length(scope_note) between 3 and 2000),
  due_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN','AWARDED','CLOSED')),
  awarded_bid_id uuid,
  decision_note text,
  decided_by uuid references users(id),
  decided_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create unique index aiec_bid_requests_one_open on aiec_bid_requests(quotation_id) where status = 'OPEN';

create table aiec_execution_bids (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references aiec_bid_requests(id),
  company_id uuid not null references companies(id),
  status text not null default 'INVITED' check (status in ('INVITED','BID','DECLINED','AWARDED','NOT_AWARDED')),
  amount numeric(14,2) check (amount is null or amount > 0),
  start_days int check (start_days is null or start_days between 0 and 365),
  note text,
  responded_at timestamptz,
  responded_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (request_id, company_id),
  check (status <> 'BID' or (amount is not null and start_days is not null))
);
alter table aiec_bid_requests add constraint aiec_bid_requests_award_fk foreign key (awarded_bid_id) references aiec_execution_bids(id);
create index aiec_execution_bids_company_idx on aiec_execution_bids(company_id);

grant select, insert, update, delete on aiec_bid_requests, aiec_execution_bids to aiec_app;
grant usage, select on sequence aiec_bid_no_seq to aiec_app;

do $$
declare
  i text := 'app.is_internal()';
  cnt text := '(company_id = app.company_id() and not app.is_technician())';
begin
  perform app.protect('aiec_bid_requests', i,
    'exists (select 1 from aiec_execution_bids b where b.request_id = aiec_bid_requests.id and b.company_id = app.company_id() and not app.is_technician())');
  perform app.protect('aiec_execution_bids', i || ' or ' || cnt);
end $$;

-- Award decisions belong to AIEC staff only, even though partners update their own bid row.
create or replace function app.guard_execution_bid() returns trigger language plpgsql as $$
begin
  if not app.is_internal() and coalesce(current_setting('app.company_id', true), '') <> ''
     and (new.status in ('AWARDED','NOT_AWARDED') or new.request_id is distinct from old.request_id or new.company_id is distinct from old.company_id) then
    raise exception 'FORBIDDEN: award decisions are made by AIEC' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger aiec_execution_bids_guard before update on aiec_execution_bids for each row execute function app.guard_execution_bid();

-- The job as an invited partner may see it: package, lift specification and components without any
-- price, plus zone and city. Null for anyone who is neither AIEC staff nor invited.
create or replace function app.execution_bid_job(p_request uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'package', jsonb_build_object('code', v.snapshot->'package'->>'code', 'title', v.snapshot->'package'->>'title',
                                  'title_hi', v.snapshot->'package'->>'title_hi', 'title_mr', v.snapshot->'package'->>'title_mr'),
    'spec', v.snapshot->'spec',
    'lines', coalesce((select jsonb_agg(jsonb_build_object('category', x->>'category', 'brand', x->>'brand', 'model', x->>'model',
                                                           'productName', x->>'productName', 'quantity', (x->>'quantity')::numeric,
                                                           'isSafetyCritical', (x->>'isSafetyCritical')::boolean))
                         from jsonb_array_elements(v.snapshot->'lines') x), '[]'::jsonb),
    'zone', z.code, 'city', z.city)
  from aiec_bid_requests r
  join market_quotations q on q.id = r.quotation_id
  join market_quotation_versions v on v.id = q.accepted_version_id
  join leads l on l.id = q.lead_id
  join zones z on z.id = l.zone_id
  where r.id = p_request
    and (app.is_internal()
         or exists (select 1 from aiec_execution_bids b where b.request_id = r.id and b.company_id = app.company_id() and not app.is_technician()))
$$;
revoke all on function app.execution_bid_job(uuid) from public;
grant execute on function app.execution_bid_job(uuid) to aiec_app;
