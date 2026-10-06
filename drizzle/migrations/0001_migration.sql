ALTER TABLE public.scans ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.scans ADD COLUMN guest_token_hash text;
ALTER TABLE public.scans ADD COLUMN ip_hash text;
CREATE INDEX scans_guest ON public.scans(guest_token_hash, created_at DESC);
CREATE INDEX scans_ip ON public.scans(ip_hash, created_at DESC);