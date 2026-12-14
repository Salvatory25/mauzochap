-- =============================================================================
-- MAUZO AI: Intelligent Business Assistant for MauzoChap
-- Migration: 20261214000000_mauzo_ai_assistant.sql
-- Safety: Strictly additive. Zero existing tables, columns, policies, or data
--         are dropped, altered, or truncated.
-- =============================================================================

-- 1. Conversations Table
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE DEFAULT public.current_business_id(),
  branch_id UUID NULL REFERENCES public.branches(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  title TEXT NOT NULL DEFAULT 'Mazungumzo Mapya',
  language TEXT NOT NULL DEFAULT 'sw' CHECK (language IN ('sw', 'en')),
  last_interaction_id TEXT NULL,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_business_user_recent
  ON public.ai_conversations (business_id, user_id, last_message_at DESC);

-- 2. Messages Table
CREATE TABLE IF NOT EXISTS public.ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE DEFAULT public.current_business_id(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL CHECK (char_length(content) <= 32000),
  structured_data JSONB NULL,
  tools_used TEXT[] NOT NULL DEFAULT '{}',
  model TEXT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  latency_ms INTEGER NULL CHECK (latency_ms IS NULL OR latency_ms >= 0),
  error_code TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation_created
  ON public.ai_messages (conversation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_ai_messages_business_user
  ON public.ai_messages (business_id, user_id, created_at DESC);

-- 3. Usage & Cost Tracking Table (Append-only for application users; written by Edge Function)
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID NULL REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  model TEXT NOT NULL,
  request_chars INTEGER NOT NULL DEFAULT 0 CHECK (request_chars >= 0),
  response_chars INTEGER NOT NULL DEFAULT 0 CHECK (response_chars >= 0),
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  tools_called TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'rate_limited', 'quota_exceeded', 'error', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_business_created
  ON public.ai_usage_logs (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_created
  ON public.ai_usage_logs (user_id, created_at DESC);

-- 4. Optional Per-Business Quota Overrides (Does not modify existing subscriptions)
CREATE TABLE IF NOT EXISTS public.ai_business_quotas (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  daily_request_limit INTEGER NULL CHECK (daily_request_limit IS NULL OR daily_request_limit >= 0),
  monthly_request_limit INTEGER NULL CHECK (monthly_request_limit IS NULL OR monthly_request_limit >= 0),
  per_minute_limit INTEGER NOT NULL DEFAULT 10 CHECK (per_minute_limit > 0 AND per_minute_limit <= 120),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Automatic updated_at Trigger Function (Scoped to AI tables)
CREATE OR REPLACE FUNCTION public.touch_mauzo_ai_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_conversations_updated_at ON public.ai_conversations;
CREATE TRIGGER trg_ai_conversations_updated_at
  BEFORE UPDATE ON public.ai_conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_mauzo_ai_updated_at();

DROP TRIGGER IF EXISTS trg_ai_business_quotas_updated_at ON public.ai_business_quotas;
CREATE TRIGGER trg_ai_business_quotas_updated_at
  BEFORE UPDATE ON public.ai_business_quotas
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_mauzo_ai_updated_at();

-- 6. Enable Row Level Security & Explicit Least-Privilege Grants
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_business_quotas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_conversations FROM PUBLIC, anon;
REVOKE ALL ON public.ai_messages FROM PUBLIC, anon;
REVOKE ALL ON public.ai_usage_logs FROM PUBLIC, anon;
REVOKE ALL ON public.ai_business_quotas FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_conversations TO authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.ai_messages TO authenticated, service_role;
GRANT SELECT ON public.ai_usage_logs TO authenticated;
GRANT ALL ON public.ai_usage_logs TO service_role;
GRANT SELECT ON public.ai_business_quotas TO authenticated;
GRANT ALL ON public.ai_business_quotas TO service_role;

-- 7. Strict Multi-Tenant + Per-User Conversation Ownership RLS Policies
DROP POLICY IF EXISTS "Users read own business AI conversations" ON public.ai_conversations;
CREATE POLICY "Users read own business AI conversations"
  ON public.ai_conversations
  FOR SELECT
  TO authenticated
  USING (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS "Users create own business AI conversations" ON public.ai_conversations;
CREATE POLICY "Users create own business AI conversations"
  ON public.ai_conversations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS "Users update own business AI conversations" ON public.ai_conversations;
CREATE POLICY "Users update own business AI conversations"
  ON public.ai_conversations
  FOR UPDATE
  TO authenticated
  USING (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
  )
  WITH CHECK (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS "Users delete own business AI conversations" ON public.ai_conversations;
CREATE POLICY "Users delete own business AI conversations"
  ON public.ai_conversations
  FOR DELETE
  TO authenticated
  USING (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
  );

-- ai_messages policies (verifies both row ownership and parent conversation ownership)
DROP POLICY IF EXISTS "Users read own business AI messages" ON public.ai_messages;
CREATE POLICY "Users read own business AI messages"
  ON public.ai_messages
  FOR SELECT
  TO authenticated
  USING (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.ai_conversations c
      WHERE c.id = ai_messages.conversation_id
        AND c.business_id = public.current_business_id()
        AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users create own business AI messages" ON public.ai_messages;
CREATE POLICY "Users create own business AI messages"
  ON public.ai_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.ai_conversations c
      WHERE c.id = ai_messages.conversation_id
        AND c.business_id = public.current_business_id()
        AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users delete own business AI messages" ON public.ai_messages;
CREATE POLICY "Users delete own business AI messages"
  ON public.ai_messages
  FOR DELETE
  TO authenticated
  USING (
    business_id = public.current_business_id()
    AND user_id = auth.uid()
  );

-- ai_usage_logs policies (Read-only for authenticated users; no INSERT/UPDATE/DELETE policies so quotas cannot be forged or cleared)
DROP POLICY IF EXISTS "Users view authorized AI usage logs" ON public.ai_usage_logs;
CREATE POLICY "Users view authorized AI usage logs"
  ON public.ai_usage_logs
  FOR SELECT
  TO authenticated
  USING (
    (
      business_id = public.current_business_id()
      AND (user_id = auth.uid() OR public.is_admin_or_manager(auth.uid()))
    )
    OR public.is_super_admin(auth.uid())
  );

-- ai_business_quotas policies
DROP POLICY IF EXISTS "Businesses read own AI quota settings" ON public.ai_business_quotas;
CREATE POLICY "Businesses read own AI quota settings"
  ON public.ai_business_quotas
  FOR SELECT
  TO authenticated
  USING (
    business_id = public.current_business_id()
    OR public.is_super_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Super admins manage AI quota settings" ON public.ai_business_quotas;
CREATE POLICY "Super admins manage AI quota settings"
  ON public.ai_business_quotas
  FOR ALL
  TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- 8. Read-Only Quota Status Helper RPC (Scoped strictly to current_business_id())
CREATE OR REPLACE FUNCTION public.get_mauzo_ai_quota_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_pkg TEXT;
  v_daily_default INTEGER := 40;
  v_monthly_default INTEGER := 500;
  v_daily_limit INTEGER;
  v_monthly_limit INTEGER;
  v_per_min_limit INTEGER := 10;
  v_is_enabled BOOLEAN := true;
  v_daily_used INTEGER := 0;
  v_monthly_used INTEGER := 0;
  v_today_start TIMESTAMPTZ;
  v_month_start TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_biz_id := public.current_business_id();
  IF v_biz_id IS NULL THEN
    RETURN jsonb_build_object(
      'is_enabled', false,
      'reason', 'no_active_business'
    );
  END IF;

  SELECT COALESCE(b.package::text, 'trial')
  INTO v_pkg
  FROM public.businesses b
  WHERE b.id = v_biz_id;

  -- Tiered package defaults (without modifying existing subscription tables)
  IF v_pkg IN ('uhuru', 'zanzibar') THEN
    v_daily_default := 200;
    v_monthly_default := 3500;
  ELSIF v_pkg = 'serengeti' THEN
    v_daily_default := 100;
    v_monthly_default := 1500;
  ELSIF v_pkg = 'kilimanjaro' THEN
    v_daily_default := 50;
    v_monthly_default := 750;
  ELSE
    v_daily_default := 25;
    v_monthly_default := 300;
  END IF;

  SELECT
    COALESCE(q.is_enabled, true),
    COALESCE(q.daily_request_limit, v_daily_default),
    COALESCE(q.monthly_request_limit, v_monthly_default),
    COALESCE(q.per_minute_limit, 10)
  INTO v_is_enabled, v_daily_limit, v_monthly_limit, v_per_min_limit
  FROM (SELECT 1) AS dummy
  LEFT JOIN public.ai_business_quotas q ON q.business_id = v_biz_id;

  -- East Africa Time (Africa/Dar_es_Salaam) day & month boundaries
  v_today_start := date_trunc('day', now() AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
  v_month_start := date_trunc('month', now() AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';

  SELECT
    COUNT(*) FILTER (WHERE l.created_at >= v_today_start AND l.status = 'success'),
    COUNT(*) FILTER (WHERE l.created_at >= v_month_start AND l.status = 'success')
  INTO v_daily_used, v_monthly_used
  FROM public.ai_usage_logs l
  WHERE l.business_id = v_biz_id;

  RETURN jsonb_build_object(
    'is_enabled', v_is_enabled,
    'package', v_pkg,
    'daily_limit', v_daily_limit,
    'daily_used', v_daily_used,
    'daily_remaining', GREATEST(v_daily_limit - v_daily_used, 0),
    'monthly_limit', v_monthly_limit,
    'monthly_used', v_monthly_used,
    'monthly_remaining', GREATEST(v_monthly_limit - v_monthly_used, 0),
    'per_minute_limit', v_per_min_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_mauzo_ai_quota_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mauzo_ai_quota_status() TO authenticated, service_role;
