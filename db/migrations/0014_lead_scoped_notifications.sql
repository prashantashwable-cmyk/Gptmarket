-- Notifications about a lead (or its survey / quotations) go only to holders of the permission who can also open
-- that lead: all-lead viewers, city-scoped staff whose zones include the lead, or the assigned salesperson.
-- Before this, zone-scoped staff were told about leads outside their zones and the link answered "not found".
create or replace function app.notify_permission_for_lead(p_permission text, p_type text, p_params jsonb, p_link text, p_lead uuid)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, params, link)
  select distinct ur.user_id, p_type, p_params, p_link
  from user_roles ur
  join role_permissions rp on rp.role_code = ur.role_code and rp.permission_code = p_permission
  join users u on u.id = ur.user_id and u.is_active
  join leads l on l.id = p_lead
  where ur.revoked_at is null
    and exists (
      select 1 from user_roles ur2 join role_permissions rp2 on rp2.role_code = ur2.role_code
       where ur2.user_id = ur.user_id and ur2.revoked_at is null
         and (rp2.permission_code = 'lead.view.all'
              or (rp2.permission_code = 'lead.view.city' and exists (select 1 from user_zones z where z.user_id = ur.user_id and z.zone_id = l.zone_id))
              or (rp2.permission_code = 'lead.view.assigned' and l.assigned_to = ur.user_id)))
$$;
revoke all on function app.notify_permission_for_lead(text, text, jsonb, text, uuid) from public;
grant execute on function app.notify_permission_for_lead(text, text, jsonb, text, uuid) to aiec_app;

-- One-time cleanup: remove notifications already sent about leads / surveys the recipient cannot open (their link
-- could only ever show "not found"). Applies the same visibility rules as above.
with linked as (
  select n.id, n.user_id,
         coalesce(case when n.link ~ '^/admin/leads/[0-9a-f-]{36}$' then substring(n.link from 14)::uuid end,
                  (select s.lead_id from site_surveys s where n.link ~ '^/admin/surveys/[0-9a-f-]{36}$' and s.id = substring(n.link from 16)::uuid)) as lead_id
    from notifications n
   where n.link ~ '^/admin/(leads|surveys)/[0-9a-f-]{36}$'
)
delete from notifications n using linked x join leads l on l.id = x.lead_id
 where n.id = x.id
   and not exists (
     select 1 from user_roles ur2 join role_permissions rp2 on rp2.role_code = ur2.role_code
      where ur2.user_id = x.user_id and ur2.revoked_at is null
        and (rp2.permission_code = 'lead.view.all'
             or (rp2.permission_code = 'lead.view.city' and exists (select 1 from user_zones z where z.user_id = x.user_id and z.zone_id = l.zone_id))
             or (rp2.permission_code = 'lead.view.assigned' and l.assigned_to = x.user_id)));
