# Security Model and Threat Mitigation

Origin AI enforces strict security boundaries between client browsers, edge runtimes, and persistence layers.

## Key Security Controls

### 1. Server-Isolated Secrets

- Private API keys (`AI_GATEWAY_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are never delivered to the client bundle.
- Client bundles only receive public publishable keys (`VITE_SUPABASE_PUBLISHABLE_KEY`) with restricted access.
- All AI Gateway inference requests execute server-side within TanStack Start server functions.

### 2. Zero-Knowledge Guest Identity

- Anonymous guests use a 256-bit entropy token generated on the client.
- The server hashes this token with a fixed salt: `SHA-256('guest:' + guestToken)`.
- The raw token is stored only on the client device in localStorage.
- If the database is compromised, guest tokens cannot be used to impersonate sessions on other platforms.

### 3. Privacy-Preserving Rate Limiting

- Client IP addresses are never stored in plain text.
- The server hashes IP addresses using SHA-256 before recording quota claims in `scan_quota_claims`.
- Quota limits expire after a 24-hour sliding window.

### 4. File Upload Hardening

File upload processing uses defensive validation checks:

- **Allowlist Filtering**: Only accepted extensions (`.txt`, `.pdf`, `.md`) are permitted.
- **Magic Number Inspection**: Binary headers are validated against recognized byte signatures to prevent extension spoofing.
- **Size Enforcements**: Strict 10MB limits prevent denial-of-service through resource exhaustion.
- **Strict Isolation**: Files are stored in a private Supabase Storage bucket (`origin-assets`) without public URLs.
- **Guaranteed Expiration**: Records specify an exact 7-day TTL and are deleted by daily cron jobs.

### 5. CSRF and Origin Protection

- RPC endpoints validate request origins against allowed host headers.
- Client authentication runs through direct OAuth flows with state verification.
