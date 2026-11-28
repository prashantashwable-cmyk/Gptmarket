-- Supplier requests for quotation (brief section 8: quotation requests). AIEC asks selected approved
-- suppliers to quote for a component category; each supplier sees only its own invitation and quote.
-- An award is a sourcing decision only: catalogue prices still go through the price-approval flow.
create sequence supplier_rfq_no_seq;
create table supplier_rfqs (
  id uuid primary key default gen_random_uuid(),
  rfq_number text not null unique default app.next_no('RFQ', 'supplier_rfq_no_seq'),
  category_code text not null references component_categories(code),
  title text not null check (length(title) between 3 and 200),
  requirements text not null check (length(requirements) between 3 and 4000),
  quantity int not null check (quantity between 1 and 100000),
  due_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN','AWARDED','CLOSED')),
  awarded_invite_id uuid,
  decision_note text,
  decided_by uuid references users(id),
  decided_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);

create table supplier_rfq_invites (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references supplier_rfqs(id),
  company_id uuid not null references companies(id),
  status text not null default 'INVITED' check (status in ('INVITED','QUOTED','DECLINED','AWARDED','NOT_AWARDED')),
  unit_price numeric(14,2) check (unit_price is null or unit_price > 0),
  delivery_days int check (delivery_days is null or delivery_days between 0 and 365),
  valid_until date,
  note text,
  responded_at timestamptz,
  responded_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (rfq_id, company_id),
  check (status <> 'QUOTED' or (unit_price is not null and delivery_days is not null and valid_until is not null))
);
alter table supplier_rfqs add constraint supplier_rfqs_award_fk foreign key (awarded_invite_id) references supplier_rfq_invites(id);
create index supplier_rfq_invites_company_idx on supplier_rfq_invites(company_id);

grant select, insert, update, delete on all tables in schema public to aiec_app;
grant usage, select on all sequences in schema public to aiec_app;

do $$
declare
  i text := 'app.is_internal()';
  cnt text := '(company_id = app.company_id() and not app.is_technician())';
begin
  -- Staff manage RFQs. A supplier reads an RFQ only when invited, and reads / answers only its own invite.
  perform app.protect('supplier_rfqs', i,
    'exists (select 1 from supplier_rfq_invites v where v.rfq_id = supplier_rfqs.id and v.company_id = app.company_id() and not app.is_technician())');
  perform app.protect('supplier_rfq_invites', i || ' or ' || cnt);
end $$;

-- Award decisions belong to AIEC staff only, even though suppliers may update their own invite row.
create or replace function app.guard_rfq_invite() returns trigger language plpgsql as $$
begin
  if not app.is_internal() and current_setting('app.company_id', true) is not null and current_setting('app.company_id', true) <> ''
     and (new.status in ('AWARDED','NOT_AWARDED') or new.rfq_id is distinct from old.rfq_id or new.company_id is distinct from old.company_id) then
    raise exception 'FORBIDDEN: award decisions are made by AIEC' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger supplier_rfq_invites_guard before update on supplier_rfq_invites for each row execute function app.guard_rfq_invite();
