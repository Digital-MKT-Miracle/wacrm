-- ============================================================
-- 072: Response time report
--
-- A "turn" is a customer message that starts a run of customer
-- messages; its response time is the gap to the next non-failed
-- agent reply. Same definition as dashboard_overview (059), so the
-- two screens agree. Bot / AI replies are not counted.
-- Turns are bucketed by when the customer asked (local dates in p_tz).
-- ============================================================
CREATE OR REPLACE FUNCTION public.report_response_times(
  p_from DATE,
  p_to DATE,
  p_tz TEXT DEFAULT 'UTC',
  p_branch UUID DEFAULT NULL,
  p_tag UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_tz TEXT := 'UTC';
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_target INTEGER;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'invalid date range' USING ERRCODE = '22023';
  END IF;

  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM now() AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN OTHERS THEN
      v_tz := 'UTC';
    END;
  END IF;

  v_start := p_from::timestamp AT TIME ZONE v_tz;
  v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz;
  SELECT a.reply_target_minutes INTO v_target FROM accounts a WHERE a.id = v_account;

  WITH convs AS (
    SELECT c.id, c.branch_id
    FROM conversations c
    WHERE c.account_id = v_account
      AND (p_branch IS NULL
           OR (p_branch = '00000000-0000-0000-0000-000000000000' AND c.branch_id IS NULL)
           OR c.branch_id = p_branch)
      AND (p_tag IS NULL OR EXISTS (
        SELECT 1 FROM contact_tags ct WHERE ct.contact_id = c.contact_id AND ct.tag_id = p_tag))
      AND EXISTS (
        SELECT 1 FROM messages m
        WHERE m.conversation_id = c.id AND m.sender_type = 'customer'
          AND m.created_at >= v_start AND m.created_at < v_end)
  ),
  streams AS (
    SELECT
      m.id,
      m.conversation_id,
      m.created_at,
      m.sender_type = 'customer' AS is_customer,
      lag(m.sender_type = 'customer') OVER w AS prev_customer,
      -- No earlier customer message at all = the conversation's first question.
      count(*) FILTER (WHERE m.sender_type = 'customer') OVER w = 1 AS first_ask
    FROM messages m
    JOIN convs cv ON cv.id = m.conversation_id
    WHERE m.created_at < v_end
      AND (m.sender_type = 'customer' OR (m.sender_type = 'agent' AND m.status <> 'failed'))
    WINDOW w AS (PARTITION BY m.conversation_id ORDER BY m.created_at, m.id)
  ),
  turns AS (
    SELECT
      s.conversation_id,
      s.created_at AS asked_at,
      s.first_ask,
      cv.branch_id,
      r.sender_id AS agent_id,
      extract(epoch FROM r.created_at - s.created_at) / 60.0 AS minutes
    FROM streams s
    JOIN convs cv ON cv.id = s.conversation_id
    LEFT JOIN LATERAL (
      SELECT m2.sender_id, m2.created_at
      FROM messages m2
      WHERE m2.conversation_id = s.conversation_id
        AND m2.created_at > s.created_at
        AND m2.sender_type = 'agent'
        AND m2.status <> 'failed'
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r ON TRUE
    WHERE s.is_customer
      AND s.prev_customer IS NOT TRUE
      AND s.created_at >= v_start
  ),
  answered AS (
    SELECT * FROM turns WHERE minutes IS NOT NULL
  )
  SELECT jsonb_build_object(
    'target_minutes', v_target,
    'turns', (SELECT count(*) FROM turns),
    'answered', (SELECT count(*) FROM answered),
    'unanswered', (SELECT count(*) FROM turns WHERE minutes IS NULL),
    'median_minutes', (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) FROM answered),
    'avg_minutes', (SELECT avg(minutes) FROM answered),
    'first_median_minutes', (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) FROM answered WHERE first_ask),
    'first_count', (SELECT count(*) FROM answered WHERE first_ask),
    'within_target', (SELECT count(*) FROM answered WHERE minutes <= v_target),
    'buckets', (
      SELECT jsonb_build_object(
        'lt1', count(*) FILTER (WHERE minutes < 1),
        '1to5', count(*) FILTER (WHERE minutes >= 1 AND minutes < 5),
        '5to15', count(*) FILTER (WHERE minutes >= 5 AND minutes < 15),
        '15to60', count(*) FILTER (WHERE minutes >= 15 AND minutes < 60),
        '1to4h', count(*) FILTER (WHERE minutes >= 60 AND minutes < 240),
        'gt4h', count(*) FILTER (WHERE minutes >= 240)
      ) FROM answered
    ),
    'by_agent', COALESCE((
      SELECT jsonb_agg(x ORDER BY x->>'name')
      FROM (
        SELECT jsonb_build_object(
          'user_id', a.agent_id,
          'name', COALESCE(pr.full_name, '—'),
          'replies', count(*),
          'median_minutes', percentile_cont(0.5) WITHIN GROUP (ORDER BY a.minutes),
          'avg_minutes', avg(a.minutes),
          'within_target', count(*) FILTER (WHERE a.minutes <= v_target)
        ) AS x
        FROM answered a
        LEFT JOIN profiles pr ON pr.user_id = a.agent_id AND pr.account_id = v_account
        GROUP BY a.agent_id, pr.full_name
      ) s
    ), '[]'::jsonb),
    'by_branch', COALESCE((
      SELECT jsonb_agg(x ORDER BY x->>'name')
      FROM (
        SELECT jsonb_build_object(
          'branch_id', t.branch_id,
          'name', b.name,
          'code', b.code,
          'turns', count(*),
          'unanswered', count(*) FILTER (WHERE t.minutes IS NULL),
          'median_minutes', percentile_cont(0.5) WITHIN GROUP (ORDER BY t.minutes),
          'avg_minutes', avg(t.minutes),
          'within_target', count(*) FILTER (WHERE t.minutes <= v_target)
        ) AS x
        FROM turns t
        LEFT JOIN branches b ON b.id = t.branch_id
        GROUP BY t.branch_id, b.name, b.code
      ) s
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

ALTER FUNCTION public.report_response_times(DATE, DATE, TEXT, UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_response_times(DATE, DATE, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_response_times(DATE, DATE, TEXT, UUID, UUID) TO authenticated;
