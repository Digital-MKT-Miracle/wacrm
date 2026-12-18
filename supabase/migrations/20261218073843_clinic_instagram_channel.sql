-- Instagram as its own source channel (chat touches and campaign codes).
-- Applied live 2026-12-18 as version 20261218073843.
alter table public.conversation_touches drop constraint conversation_touches_source_channel_check;
alter table public.conversation_touches add constraint conversation_touches_source_channel_check
  check (source_channel in ('meta_ctwa','meta_form','google','youtube','tiktok','instagram','linktree','kol','organic','walk_in','referral','other'));

alter table public.campaign_codes drop constraint campaign_codes_channel_check;
alter table public.campaign_codes add constraint campaign_codes_channel_check
  check (channel in ('meta','google','youtube','tiktok','instagram','linktree','kol','organic','other'));
