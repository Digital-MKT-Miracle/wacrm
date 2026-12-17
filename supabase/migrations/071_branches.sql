-- ============================================================
-- 071: Branches + chat reports
--
-- Branches are account-scoped labels (one WhatsApp number shared by
-- all branches). A conversation carries an optional branch_id, set by
-- hand from the inbox or automatically from the assigned agent's
-- branch (branch_members). report_chats() aggregates conversations
-- for the Reports page in a single JSON payload.
-- ============================================================

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  code TEXT NOT NULL CHECK (length(btrim(code)) BETWEEN 1 AND 30),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS branches_account_code_key
  ON branches (account_id, lower(code));

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS branches_select ON branches;
DROP POLICY IF EXISTS branches_insert ON branches;
DROP POLICY IF EXISTS branches_update ON branches;
DROP POLICY IF EXISTS branches_delete ON branches;
CREATE POLICY branches_select ON branches FOR SELECT USING (is_account_member(account_id));
CREATE POLICY branches_insert ON branches FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY branches_update ON branches FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY branches_delete ON branches FOR DELETE USING (is_account_member(account_id, 'admin'));

-- Agent → branch mapping (one branch per member).
CREATE TABLE IF NOT EXISTS branch_members (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  PRIMARY KEY (account_id, user_id)
);

ALTER TABLE branch_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS branch_members_select ON branch_members;
DROP POLICY IF EXISTS branch_members_insert ON branch_members;
DROP POLICY IF EXISTS branch_members_update ON branch_members;
DROP POLICY IF EXISTS branch_members_delete ON branch_members;
CREATE POLICY branch_members_select ON branch_members FOR SELECT USING (is_account_member(account_id));
CREATE POLICY branch_members_insert ON branch_members FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY branch_members_update ON branch_members FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY branch_members_delete ON branch_members FOR DELETE USING (is_account_member(account_id, 'admin'));

-- Branch and member must belong to the row's account.
CREATE OR REPLACE FUNCTION public.enforce_branch_member_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM branches b WHERE b.id = NEW.branch_id AND b.account_id = NEW.account_id)
     OR NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = NEW.user_id AND p.account_id = NEW.account_id) THEN
    RAISE EXCEPTION 'branch or member does not belong to account %', NEW.account_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.enforce_branch_member_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_branch_member_account() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS branch_members_enforce_account ON branch_members;
CREATE TRIGGER branch_members_enforce_account
  BEFORE INSERT OR UPDATE ON branch_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_branch_member_account();

-- Conversation branch.
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_account_branch
  ON conversations (account_id, branch_id);

-- Validates a hand-picked branch and fills an empty one from the
-- assigned agent's mapping.
CREATE OR REPLACE FUNCTION public.set_conversation_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.branch_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM branches b WHERE b.id = NEW.branch_id AND b.account_id = NEW.account_id) THEN
    RAISE EXCEPTION 'branch % does not belong to account %', NEW.branch_id, NEW.account_id
      USING ERRCODE = '23514';
  END IF;

  IF NEW.branch_id IS NULL AND NEW.assigned_agent_id IS NOT NULL THEN
    SELECT bm.branch_id INTO NEW.branch_id
    FROM branch_members bm
    WHERE bm.account_id = NEW.account_id AND bm.user_id = NEW.assigned_agent_id;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.set_conversation_branch() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_conversation_branch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS conversations_set_branch ON conversations;
CREATE TRIGGER conversations_set_branch
  BEFORE INSERT OR UPDATE OF branch_id, assigned_agent_id, account_id ON conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_conversation_branch();

-- ============================================================
-- report_chats: conversations created in [p_from, p_to] (local dates
-- in p_tz), optionally filtered by branch (p_branch; the nil UUID
-- means "no branch") and contact tag (p_tag).
-- ============================================================
CREATE OR REPLACE FUNCTION public.report_chats(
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

  WITH convs AS (
    SELECT c.id, c.created_at, c.status, c.branch_id, c.contact_id, c.assigned_agent_id
    FROM conversations c
    WHERE c.account_id = v_account
      AND c.created_at >= v_start AND c.created_at < v_end
      AND (p_branch IS NULL
           OR (p_branch = '00000000-0000-0000-0000-000000000000' AND c.branch_id IS NULL)
           OR c.branch_id = p_branch)
      AND (p_tag IS NULL OR EXISTS (
        SELECT 1 FROM contact_tags ct WHERE ct.contact_id = c.contact_id AND ct.tag_id = p_tag))
  ),
  conv_tags AS (
    SELECT cv.id AS conversation_id, t.id AS tag_id, t.name, t.color
    FROM convs cv
    JOIN contact_tags ct ON ct.contact_id = cv.contact_id
    JOIN tags t ON t.id = ct.tag_id AND t.account_id = v_account
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM convs),
    'unique_contacts', (SELECT count(DISTINCT contact_id) FROM convs),
    'unique_tags', (SELECT count(DISTINCT tag_id) FROM conv_tags),
    'by_branch', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('branch_id', x.branch_id, 'name', x.name, 'code', x.code, 'count', x.n)
                       ORDER BY x.n DESC, x.name)
      FROM (
        SELECT cv.branch_id, b.name, b.code, count(*) AS n
        FROM convs cv LEFT JOIN branches b ON b.id = cv.branch_id
        GROUP BY cv.branch_id, b.name, b.code
      ) x
    ), '[]'::jsonb),
    'by_tag', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('tag_id', x.tag_id, 'name', x.name, 'color', x.color,
                                          'count', x.n, 'open', x.open_n, 'closed', x.closed_n)
                       ORDER BY x.n DESC, x.name)
      FROM (
        SELECT ctg.tag_id, ctg.name, ctg.color, count(*) AS n,
               count(*) FILTER (WHERE cv.status <> 'closed') AS open_n,
               count(*) FILTER (WHERE cv.status = 'closed') AS closed_n
        FROM conv_tags ctg JOIN convs cv ON cv.id = ctg.conversation_id
        GROUP BY ctg.tag_id, ctg.name, ctg.color
      ) x
    ), '[]'::jsonb),
    -- shortcut: chat list capped at 5000 rows, page it if a range ever exceeds that.
    'rows', COALESCE((
      SELECT jsonb_agg(r ORDER BY r->>'created_at' DESC)
      FROM (
        SELECT jsonb_build_object(
          'id', cv.id,
          'created_at', cv.created_at,
          'status', cv.status,
          'contact_name', ct.name,
          'phone', ct.phone,
          'branch', b.name,
          'branch_code', b.code,
          'agent', pr.full_name,
          'tags', COALESCE((SELECT jsonb_agg(ctg.name ORDER BY ctg.name)
                            FROM conv_tags ctg WHERE ctg.conversation_id = cv.id), '[]'::jsonb)
        ) AS r
        FROM convs cv
        JOIN contacts ct ON ct.id = cv.contact_id
        LEFT JOIN branches b ON b.id = cv.branch_id
        LEFT JOIN profiles pr ON pr.user_id = cv.assigned_agent_id AND pr.account_id = v_account
        ORDER BY cv.created_at DESC
        LIMIT 5000
      ) s
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

ALTER FUNCTION public.report_chats(DATE, DATE, TEXT, UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_chats(DATE, DATE, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_chats(DATE, DATE, TEXT, UUID, UUID) TO authenticated;

-- ============================================================
-- redeem_invitation (from 047): also treat branches as account data,
-- so accepting an invite never silently deletes an account that has them.
-- ============================================================
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM branches WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM branch_members WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
