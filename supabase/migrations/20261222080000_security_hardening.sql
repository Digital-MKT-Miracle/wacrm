-- Shared rate-limit counters, a security event log, and a sane-price check.
-- Both tables are service-role only: RLS on, no policies, no grants.

CREATE TABLE IF NOT EXISTS public.rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rate_limits TO service_role;

CREATE TABLE IF NOT EXISTS public.security_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  kind TEXT NOT NULL,
  ip TEXT,
  user_id UUID,
  account_id UUID,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS security_events_created_at_idx
  ON public.security_events (created_at DESC);
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.security_events TO service_role;

-- Fixed-window counter. The upsert is atomic, so every server instance
-- shares one budget per key.
CREATE OR REPLACE FUNCTION public.hit_rate_limit(p_key TEXT, p_window_ms INTEGER)
RETURNS TABLE (hits INTEGER, resets_at TIMESTAMPTZ)
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Occasional cleanup, so neither table needs a scheduled job.
  IF random() < 0.01 THEN
    DELETE FROM rate_limits WHERE reset_at < NOW();
    DELETE FROM security_events WHERE created_at < NOW() - INTERVAL '90 days';
  END IF;

  RETURN QUERY
  INSERT INTO rate_limits AS r (key, count, reset_at)
  VALUES (p_key, 1, NOW() + p_window_ms * INTERVAL '1 millisecond')
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN r.reset_at <= NOW() THEN 1 ELSE r.count + 1 END,
    reset_at = CASE WHEN r.reset_at <= NOW() THEN EXCLUDED.reset_at ELSE r.reset_at END
  RETURNING r.count, r.reset_at;
END;
$$;
REVOKE ALL ON FUNCTION public.hit_rate_limit(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_rate_limit(TEXT, INTEGER) TO service_role;

-- The upper bound also rejects NaN, which Postgres sorts above every number.
ALTER TABLE public.deals DROP CONSTRAINT IF EXISTS deals_value_sane;
ALTER TABLE public.deals ADD CONSTRAINT deals_value_sane
  CHECK (value >= 0 AND value < 1000000000000);
