CREATE TABLE public.scan_quota_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash text NOT NULL,
  user_id uuid,
  is_guest boolean NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'consumed', 'released')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX scan_quota_claims_ip_created ON public.scan_quota_claims(ip_hash, created_at DESC);
CREATE INDEX scan_quota_claims_user_created ON public.scan_quota_claims(user_id, created_at DESC);
ALTER TABLE public.scan_quota_claims ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.scan_quota_claims TO service_role;

CREATE OR REPLACE FUNCTION public.claim_scan_quota(
  p_ip_hash text,
  p_user_id uuid,
  p_guest boolean,
  p_now timestamptz DEFAULT now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claim_id uuid;
  active_statuses text[] := ARRAY['reserved', 'consumed'];
BEGIN
  IF p_ip_hash IS NULL OR (p_guest AND p_user_id IS NOT NULL) OR (NOT p_guest AND p_user_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid quota identity';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ip:' || p_ip_hash, 0));
  IF p_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('user:' || p_user_id::text, 0));
  END IF;

  IF (
    SELECT count(*)
    FROM public.scan_quota_claims
    WHERE ip_hash = p_ip_hash
      AND status = ANY(active_statuses)
      AND created_at >= p_now - interval '1 minute'
  ) >= 3 THEN
    RAISE EXCEPTION 'Per-minute quota exceeded';
  END IF;

  IF p_user_id IS NOT NULL THEN
    IF (
      SELECT count(*)
      FROM public.scan_quota_claims
      WHERE user_id = p_user_id
        AND status = ANY(active_statuses)
        AND created_at >= p_now - interval '1 day'
    ) >= 50 THEN
      RAISE EXCEPTION 'Daily quota exceeded';
    END IF;
  ELSIF (
    SELECT count(*)
    FROM public.scan_quota_claims
    WHERE is_guest
      AND ip_hash = p_ip_hash
      AND status = ANY(active_statuses)
      AND created_at >= p_now - interval '1 day'
  ) >= 10 THEN
    RAISE EXCEPTION 'Daily guest quota exceeded';
  END IF;

  INSERT INTO public.scan_quota_claims (ip_hash, user_id, is_guest, status, created_at)
  VALUES (p_ip_hash, p_user_id, p_guest, 'reserved', p_now)
  RETURNING id INTO claim_id;

  RETURN claim_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_scan_quota(p_claim_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.scan_quota_claims
  SET status = 'released'
  WHERE id = p_claim_id AND status = 'reserved';
$$;

CREATE OR REPLACE FUNCTION public.consume_scan_quota(p_claim_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.scan_quota_claims
  SET status = 'consumed'
  WHERE id = p_claim_id AND status = 'reserved';
$$;

REVOKE ALL ON FUNCTION public.claim_scan_quota(text, uuid, boolean, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_scan_quota(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_scan_quota(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_scan_quota(text, uuid, boolean, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_scan_quota(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_scan_quota(uuid) TO service_role;
