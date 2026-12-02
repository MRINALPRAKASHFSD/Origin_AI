# Security Model and Threat Mitigation

Origin AI enforces server-side isolation between browser clients, inference gateways, object storage, and PostgreSQL.

## Key Security Controls

### 1. Server-Isolated Secrets

- Private API keys (`AI_GATEWAY_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ASSET_CLEANUP_CRON_SECRET`) stay strictly on the server.
- Client bundles receive only public Supabase configuration (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
- Upstream provider errors and Zod schema validation failures are sanitized before returning errors to the UI.

### 2. Zero-Knowledge Guest Identity

- Unauthenticated guests generate a random 256-bit UUID token in client `localStorage`.
- The server hashes the token with a prefix salt (`SHA-256('guest:' + guestToken)`) before matching `guest_token_hash`.
- Direct client table queries are disabled; all reads and writes pass through server-side ownership checks.

### 3. Privacy-Preserving Rate Limiting and Rollback

- Client IP addresses are hashed with SHA-256 (`ip_hash`) before checking daily sliding-window quotas in `scan_quota_claims`.
- Failed image uploads, corrupt rasters, or upstream timeouts release reserved quota claims before throwing.

### 4. Image and File Upload Hardening

- **Extension and MIME Matching**: Validates file extensions against verified MIME headers (`image/jpeg`, `image/png`, `image/webp`, `text/plain`, `application/pdf`, `text/markdown`).
- **Magic Header and Trailer Inspection**: Checks leading headers and trailing EOF markers before full decoding.
- **Resource Bounds**: Enforces a 10 MB file ceiling, 40 MP decompression cap, and 16x16 minimum pixel check to block zip/pixel bombs.
- **Private Storage Isolation**: Stores original uploads in the private `origin-assets` bucket with zero public URLs and a 7-day expiration policy.

### 5. Forensic Verification Audit

Every image verification report tracks 40 audited security controls across 7 categories and 14 failure-boundary scenarios, exportable in both Markdown and PDF formats.
