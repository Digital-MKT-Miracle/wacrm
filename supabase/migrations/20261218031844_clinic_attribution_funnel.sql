-- Copied verbatim from the live project (applied 2026-12-18) so that
-- `supabase db reset` reproduces it locally. Do not edit: it is already applied.
create or replace function public.enforce_branch_same_account()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare b uuid := coalesce(to_jsonb(new)->>'home_branch_id', to_jsonb(new)->>'branch_id')::uuid;
begin
  if b is not null and not exists (select 1 from branches where id = b and account_id = new.account_id) then
    raise exception 'branch % does not belong to account %', b, new.account_id using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_branch_same_account() from public, anon, authenticated;

create table public.campaign_codes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  code text not null check (code = upper(btrim(code)) and length(code) between 3 and 60 and code !~ '^#'),
  channel text not null check (channel in ('meta','google','youtube','tiktok','linktree','kol','organic','other')),
  branch_id uuid references public.branches(id) on delete set null,
  campaign_name text, platform_campaign_id text, starts_on date, ends_on date,
  created_at timestamptz not null default now(),
  unique (account_id, code)
);
create index campaign_codes_branch_idx on public.campaign_codes(branch_id);
create trigger campaign_codes_branch_account before insert or update of branch_id on public.campaign_codes
  for each row execute function public.enforce_branch_same_account();
alter table public.campaign_codes enable row level security;
create policy campaign_codes_select on public.campaign_codes for select using (public.is_account_member(account_id));
create policy campaign_codes_insert on public.campaign_codes for insert with check (public.is_account_member(account_id, 'admin'));
create policy campaign_codes_update on public.campaign_codes for update using (public.is_account_member(account_id, 'admin')) with check (public.is_account_member(account_id, 'admin'));
create policy campaign_codes_delete on public.campaign_codes for delete using (public.is_account_member(account_id, 'admin'));

create table public.conversation_touches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  started_at timestamptz not null default now(),
  first_inbound_at timestamptz,
  first_reply_at timestamptz,
  source_level text not null check (source_level in ('meta_referral','code','time_match','self_reported','unknown')),
  source_channel text check (source_channel in ('meta_ctwa','meta_form','google','youtube','tiktok','linktree','kol','organic','walk_in','referral','other')),
  campaign_code_id uuid references public.campaign_codes(id) on delete set null,
  ad_id text, ctwa_clid text,
  referral jsonb check (referral is null or (jsonb_typeof(referral) = 'object' and octet_length(referral::text) <= 16384))
);
create index conversation_touches_conv_idx on public.conversation_touches(conversation_id, started_at desc);
create index conversation_touches_account_idx on public.conversation_touches(account_id, started_at);
create index conversation_touches_code_idx on public.conversation_touches(campaign_code_id);
create index conversation_touches_branch_idx on public.conversation_touches(branch_id);
create index conversation_touches_ad_idx on public.conversation_touches(ad_id) where ad_id is not null;
create trigger conversation_touches_branch_account before insert or update of branch_id on public.conversation_touches
  for each row execute function public.enforce_branch_same_account();
alter table public.conversation_touches enable row level security;
create policy conversation_touches_select on public.conversation_touches for select using (public.is_account_member(account_id));
create policy conversation_touches_update on public.conversation_touches for update using (public.is_account_member(account_id, 'agent')) with check (public.is_account_member(account_id, 'agent'));
alter table public.conversations add column current_touch_id uuid references public.conversation_touches(id) on delete set null;

create table public.link_clicks (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_code_id uuid not null references public.campaign_codes(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  clicked_at timestamptz not null default now(),
  gclid text check (gclid is null or length(gclid) <= 200),
  touch_id uuid references public.conversation_touches(id) on delete set null
);
create index link_clicks_match_idx on public.link_clicks(branch_id, clicked_at) where touch_id is null;
create index link_clicks_code_idx on public.link_clicks(campaign_code_id);
create index link_clicks_touch_idx on public.link_clicks(touch_id);
create trigger link_clicks_branch_account before insert or update of branch_id on public.link_clicks
  for each row execute function public.enforce_branch_same_account();
alter table public.link_clicks enable row level security;
create policy link_clicks_select on public.link_clicks for select using (public.is_account_member(account_id));

alter table public.contacts
  add column last_referral_source jsonb check (last_referral_source is null or (jsonb_typeof(last_referral_source) = 'object' and octet_length(last_referral_source::text) <= 16384)),
  add column last_referral_received_at timestamptz,
  add column home_branch_id uuid references public.branches(id) on delete set null,
  add column patient_type text check (patient_type in ('new','existing'));
create index contacts_home_branch_idx on public.contacts(home_branch_id);
create trigger contacts_home_branch_account before insert or update of home_branch_id on public.contacts
  for each row execute function public.enforce_branch_same_account();

alter table public.pipeline_stages add column stage_key text check (stage_key in ('chat','qualified','booked','confirmed','visited','consulted','paid','rebooked'));
create unique index pipeline_stages_key_uidx on public.pipeline_stages(pipeline_id, stage_key) where stage_key is not null;

alter table public.deals
  add column touch_id uuid references public.conversation_touches(id) on delete set null,
  add column qualified_at timestamptz, add column booked_at timestamptz, add column confirmed_at timestamptz,
  add column visited_at timestamptz, add column consulted_at timestamptz, add column paid_at timestamptz, add column rebooked_at timestamptz,
  add column close_status text check (close_status in ('tidak_respon','hanya_tanya_harga','no_show','konsultasi_saja','tidak_disarankan_dokter','batal')),
  add column lost_reason text check (lost_reason in ('harga','jadwal','lokasi','ragu_takut','klinik_lain','hanya_info','lainnya')),
  add column treatment_group text check (treatment_group in ('facial','laser','energy_device','lifting','booster','injectable','body','surgery','other'));
create index deals_paid_at_idx on public.deals(account_id, paid_at) where paid_at is not null;
create index deals_conversation_idx on public.deals(conversation_id);
create index deals_touch_idx on public.deals(touch_id);

create or replace function public.stamp_deal_stage_times()
returns trigger language plpgsql set search_path to 'public' as $$
declare k text;
begin
  if tg_op = 'INSERT' and new.touch_id is null and new.conversation_id is not null then
    select current_touch_id into new.touch_id from conversations where id = new.conversation_id;
  end if;
  if tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id then
    return new;
  end if;
  select stage_key into k from pipeline_stages where id = new.stage_id;
  case k
    when 'qualified' then new.qualified_at := coalesce(new.qualified_at, now());
    when 'booked'    then new.booked_at    := coalesce(new.booked_at, now());
    when 'confirmed' then new.confirmed_at := coalesce(new.confirmed_at, now());
    when 'visited'   then new.visited_at   := coalesce(new.visited_at, now());
    when 'consulted' then new.consulted_at := coalesce(new.consulted_at, now());
    when 'paid'      then new.paid_at      := coalesce(new.paid_at, now());
    when 'rebooked'  then new.rebooked_at  := coalesce(new.rebooked_at, now());
    else null;
  end case;
  return new;
end;
$$;
revoke execute on function public.stamp_deal_stage_times() from public, anon, authenticated;
create trigger deals_stamp_stage_times before insert or update of stage_id on public.deals
  for each row execute function public.stamp_deal_stage_times();

create or replace function public.record_meta_referral(p_conversation_id uuid, p_referral jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare c record; t uuid;
begin
  select id, account_id, branch_id, contact_id into c from conversations where id = p_conversation_id for update;
  if not found then
    raise exception 'conversation % not found', p_conversation_id;
  end if;
  insert into conversation_touches(account_id, conversation_id, branch_id, source_level, source_channel, ad_id, ctwa_clid, referral)
  values (c.account_id, c.id, c.branch_id, 'meta_referral', 'meta_ctwa', p_referral->>'source_id', p_referral->>'ctwa_clid', p_referral)
  returning id into t;
  update conversations set current_touch_id = t where id = c.id;
  update contacts
     set referral_source = coalesce(referral_source, p_referral),
         referral_received_at = coalesce(referral_received_at, now()),
         last_referral_source = p_referral, last_referral_received_at = now()
   where id = c.contact_id;
  return t;
end;
$$;
revoke execute on function public.record_meta_referral(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_meta_referral(uuid, jsonb) to service_role;

create or replace function public.track_conversation_source()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  c record; t record; cc record;
  prev_in timestamptz; click_id bigint; n int;
  lvl text; chan text; code_id uuid; new_t uuid;
begin
  if new.sender_type = 'agent' and not new.ai_generated and new.status <> 'failed' then
    update conversation_touches ct set first_reply_at = new.created_at
      from conversations cv
     where cv.id = new.conversation_id and ct.id = cv.current_touch_id
       and ct.first_reply_at is null and ct.first_inbound_at is not null
       and new.created_at >= ct.first_inbound_at;
    return null;
  end if;
  if new.sender_type <> 'customer' then
    return null;
  end if;
  select id, account_id, branch_id, current_touch_id into c from conversations where id = new.conversation_id for update;
  select id, campaign_code_id, first_inbound_at into t from conversation_touches where id = c.current_touch_id;
  if t.id is not null and t.first_inbound_at is null then
    update conversation_touches set first_inbound_at = new.created_at where id = t.id;
    return null;
  end if;
  select id, channel into cc from campaign_codes
   where account_id = c.account_id and new.content_text is not null
     and strpos(upper(new.content_text), code) > 0
   order by length(code) desc limit 1;
  select max(created_at) into prev_in from messages
   where conversation_id = c.id and sender_type = 'customer' and id <> new.id;
  if t.id is not null
     and (cc.id is null or cc.id is not distinct from t.campaign_code_id)
     and prev_in is not null and new.created_at - prev_in < interval '7 days' then
    return null;
  end if;
  if cc.id is not null then
    lvl := 'code'; code_id := cc.id;
    chan := case cc.channel when 'meta' then 'meta_ctwa' else cc.channel end;
  else
    lvl := 'unknown';
    if c.branch_id is not null then
      select count(*), min(id) into n, click_id from link_clicks
       where branch_id = c.branch_id and touch_id is null
         and clicked_at between new.created_at - interval '10 minutes' and new.created_at;
      if n = 1 then
        select 'time_match', k.id, case k.channel when 'meta' then 'meta_ctwa' else k.channel end
          into lvl, code_id, chan
          from link_clicks lc join campaign_codes k on k.id = lc.campaign_code_id
         where lc.id = click_id;
      end if;
    end if;
    if lvl = 'unknown' and t.id is not null then
      chan := 'organic';
    end if;
  end if;
  insert into conversation_touches(account_id, conversation_id, branch_id, started_at, first_inbound_at, source_level, source_channel, campaign_code_id)
  values (c.account_id, c.id, c.branch_id, new.created_at, new.created_at, lvl, chan, code_id)
  returning id into new_t;
  if lvl = 'time_match' then
    update link_clicks set touch_id = new_t where id = click_id;
  end if;
  update conversations set current_touch_id = new_t where id = c.id;
  return null;
end;
$$;
revoke execute on function public.track_conversation_source() from public, anon, authenticated;
create trigger messages_track_conversation_source after insert on public.messages
  for each row execute function public.track_conversation_source();

create view public.contact_patient_summary with (security_invoker = true) as
select ct.id as contact_id, ct.account_id, ct.home_branch_id, ct.patient_type,
  d.first_paid_at, d.last_paid_at,
  coalesce(d.paid_visits, 0) as paid_visits, coalesce(d.spend_12m, 0) as spend_12m,
  coalesce(d.doctor_advised_against, false) as doctor_advised_against, cv.last_chat_at
from public.contacts ct
left join lateral (
  select min(paid_at) as first_paid_at, max(paid_at) as last_paid_at, count(paid_at) as paid_visits,
         sum(value) filter (where paid_at > now() - interval '12 months') as spend_12m,
         bool_or(close_status = 'tidak_disarankan_dokter') as doctor_advised_against
    from public.deals where contact_id = ct.id
) d on true
left join lateral (select max(last_inbound_at) as last_chat_at from public.conversations where contact_id = ct.id) cv on true;
