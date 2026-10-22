INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'origin-assets',
  'origin-assets',
  false,
  209715200,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'video/mp4', 'video/webm', 'video/quicktime'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE public.file_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  guest_token_hash text,
  storage_bucket text NOT NULL DEFAULT 'origin-assets',
  storage_key text NOT NULL UNIQUE,
  original_filename text NOT NULL CHECK (char_length(original_filename) BETWEEN 1 AND 160),
  asset_kind text NOT NULL CHECK (asset_kind IN ('image', 'document', 'video')),
  claimed_mime_type text NOT NULL,
  verified_mime_type text,
  file_size bigint CHECK (file_size IS NULL OR file_size > 0),
  upload_status text NOT NULL DEFAULT 'authorized' CHECK (upload_status IN ('authorized', 'uploaded', 'rejected', 'expired', 'deleted')),
  processing_status text NOT NULL DEFAULT 'not_started' CHECK (processing_status IN ('not_started', 'queued', 'processing', 'completed', 'completed_with_limitations', 'failed', 'cancelled')),
  client_request_id uuid NOT NULL UNIQUE,
  failure_code text CHECK (failure_code IS NULL OR char_length(failure_code) <= 80),
  failure_message text CHECK (failure_message IS NULL OR char_length(failure_message) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  upload_authorized_until timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((user_id IS NOT NULL AND guest_token_hash IS NULL) OR (user_id IS NULL AND guest_token_hash IS NOT NULL)),
  CHECK (file_size IS NULL OR file_size <= 209715200)
);

CREATE INDEX file_assets_user_created ON public.file_assets(user_id, created_at DESC);
CREATE INDEX file_assets_guest_created ON public.file_assets(guest_token_hash, created_at DESC);
CREATE INDEX file_assets_expiry ON public.file_assets(expires_at) WHERE upload_status NOT IN ('deleted', 'expired');

CREATE TABLE public.analysis_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.file_assets(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('created', 'uploading', 'uploaded', 'queued', 'processing', 'completed', 'completed_with_limitations', 'failed', 'cancelled')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  locked_at timestamptz,
  locked_by text CHECK (locked_by IS NULL OR char_length(locked_by) <= 160),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  failure_code text CHECK (failure_code IS NULL OR char_length(failure_code) <= 80),
  failure_message text CHECK (failure_message IS NULL OR char_length(failure_message) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX analysis_jobs_queue ON public.analysis_jobs(status, next_attempt_at, created_at);
CREATE INDEX analysis_jobs_asset ON public.analysis_jobs(asset_id, created_at DESC);

CREATE TABLE public.file_upload_quota_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash text NOT NULL,
  user_id uuid,
  is_guest boolean NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 209715200),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'consumed', 'released')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX file_upload_quota_ip_created ON public.file_upload_quota_claims(ip_hash, created_at DESC);
CREATE INDEX file_upload_quota_user_created ON public.file_upload_quota_claims(user_id, created_at DESC);

ALTER TABLE public.file_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analysis_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_upload_quota_claims ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.file_assets TO service_role;
GRANT ALL ON public.analysis_jobs TO service_role;
GRANT ALL ON public.file_upload_quota_claims TO service_role;

CREATE OR REPLACE FUNCTION public.claim_file_upload_quota(
  p_ip_hash text,
  p_user_id uuid,
  p_guest boolean,
  p_file_size bigint,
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
  daily_bytes bigint;
BEGIN
  IF p_ip_hash IS NULL OR p_file_size IS NULL OR p_file_size <= 0 OR p_file_size > 209715200
     OR (p_guest AND p_user_id IS NOT NULL) OR (NOT p_guest AND p_user_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid file upload quota request';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('file-ip:' || p_ip_hash, 0));
  IF p_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('file-user:' || p_user_id::text, 0));
  END IF;

  IF (
    SELECT count(*)
    FROM public.file_upload_quota_claims
    WHERE ip_hash = p_ip_hash AND status = ANY(active_statuses)
      AND created_at >= p_now - interval '1 hour'
  ) >= 10 THEN
    RAISE EXCEPTION 'Hourly file upload quota exceeded';
  END IF;

  SELECT coalesce(sum(file_size), 0) INTO daily_bytes
  FROM public.file_upload_quota_claims
  WHERE status = ANY(active_statuses) AND created_at >= p_now - interval '1 day'
    AND ((p_user_id IS NOT NULL AND user_id = p_user_id) OR (p_user_id IS NULL AND is_guest AND ip_hash = p_ip_hash));

  IF p_user_id IS NOT NULL AND (
    SELECT count(*) FROM public.file_upload_quota_claims
    WHERE user_id = p_user_id AND status = ANY(active_statuses) AND created_at >= p_now - interval '1 day'
  ) >= 20 THEN
    RAISE EXCEPTION 'Daily file upload quota exceeded';
  END IF;

  IF p_user_id IS NULL AND (
    SELECT count(*) FROM public.file_upload_quota_claims
    WHERE is_guest AND ip_hash = p_ip_hash AND status = ANY(active_statuses) AND created_at >= p_now - interval '1 day'
  ) >= 5 THEN
    RAISE EXCEPTION 'Daily guest file upload quota exceeded';
  END IF;

  IF daily_bytes + p_file_size > (CASE WHEN p_user_id IS NULL THEN 524288000 ELSE 2147483648 END) THEN
    RAISE EXCEPTION 'Daily file upload bytes quota exceeded';
  END IF;

  INSERT INTO public.file_upload_quota_claims (ip_hash, user_id, is_guest, file_size, status, created_at)
  VALUES (p_ip_hash, p_user_id, p_guest, p_file_size, 'reserved', p_now)
  RETURNING id INTO claim_id;
  RETURN claim_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_file_upload_quota(p_claim_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.file_upload_quota_claims SET status = 'released'
  WHERE id = p_claim_id AND status = 'reserved';
$$;

CREATE OR REPLACE FUNCTION public.consume_file_upload_quota(p_claim_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.file_upload_quota_claims SET status = 'consumed'
  WHERE id = p_claim_id AND status = 'reserved';
$$;

CREATE OR REPLACE FUNCTION public.enforce_analysis_job_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'created' AND NEW.status IN ('uploading', 'uploaded', 'queued', 'failed', 'cancelled')) OR
    (OLD.status = 'uploading' AND NEW.status IN ('uploaded', 'failed', 'cancelled')) OR
    (OLD.status = 'uploaded' AND NEW.status IN ('queued', 'failed', 'cancelled')) OR
    (OLD.status = 'queued' AND NEW.status IN ('processing', 'failed', 'cancelled')) OR
    (OLD.status = 'processing' AND NEW.status IN ('completed', 'completed_with_limitations', 'failed', 'cancelled')) OR
    (OLD.status = 'failed' AND NEW.status IN ('queued', 'cancelled'))
  ) THEN
    RAISE EXCEPTION 'Invalid analysis job transition: % -> %', OLD.status, NEW.status;
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER analysis_job_transition_guard
BEFORE UPDATE ON public.analysis_jobs
FOR EACH ROW EXECUTE FUNCTION public.enforce_analysis_job_transition();

CREATE OR REPLACE FUNCTION public.transition_analysis_job(
  p_job_id uuid,
  p_status text,
  p_failure_code text DEFAULT NULL,
  p_failure_message text DEFAULT NULL,
  p_locked_by text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected_rows integer;
  current_attempts integer;
  allowed_attempts integer;
BEGIN
  SELECT attempt_count, max_attempts
  INTO current_attempts, allowed_attempts
  FROM public.analysis_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF p_status IN ('queued', 'processing') AND current_attempts >= allowed_attempts THEN
    RAISE EXCEPTION 'Analysis job has reached its retry limit';
  END IF;

  UPDATE public.analysis_jobs
  SET status = p_status,
      failure_code = p_failure_code,
      failure_message = p_failure_message,
      locked_by = CASE WHEN p_status = 'processing' THEN p_locked_by ELSE NULL END,
      locked_at = CASE WHEN p_status = 'processing' THEN now() ELSE NULL END,
      attempt_count = CASE WHEN p_status = 'processing' THEN attempt_count + 1 ELSE attempt_count END,
      next_attempt_at = CASE WHEN p_status = 'failed' THEN now() + interval '1 minute' ELSE next_attempt_at END
  WHERE id = p_job_id;
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  UPDATE public.file_assets a
  SET processing_status = CASE
    WHEN p_status IN ('queued', 'processing') THEN p_status
    WHEN p_status IN ('completed', 'completed_with_limitations', 'failed', 'cancelled') THEN p_status
    ELSE processing_status
  END
  FROM public.analysis_jobs j
  WHERE j.id = p_job_id AND a.id = j.asset_id;
  RETURN affected_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_file_upload_quota(text, uuid, boolean, bigint, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_file_upload_quota(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_file_upload_quota(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transition_analysis_job(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_file_upload_quota(text, uuid, boolean, bigint, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_file_upload_quota(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_file_upload_quota(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_analysis_job(uuid, text, text, text, text) TO service_role;
