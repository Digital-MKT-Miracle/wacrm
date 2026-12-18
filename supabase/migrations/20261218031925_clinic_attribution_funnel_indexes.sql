-- Copied verbatim from the live project (applied 2026-12-18).
drop index if exists public.deals_conversation_idx;  -- duplicate of idx_deals_conversation_id
create index if not exists conversations_current_touch_idx on public.conversations(current_touch_id);
create index if not exists link_clicks_account_idx on public.link_clicks(account_id);
