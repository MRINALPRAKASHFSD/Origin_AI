# System Architecture

Origin AI combines TanStack Start server rendering, server-isolated model calls, deterministic pixel analysis, and private object storage to analyze text and image inputs without exposing API keys or database credentials to browsers.

## Architecture Diagram

```
+------------------------------------------------------------------------+
|                             Client Browser                             |
|  - React 19 / TanStack Router (/analyze, /scans/$id, /evaluation)      |
|  - Radix UI + Tailwind CSS v4                                          |
|  - Browser Guest Token (256-bit localStorage token)                    |
+------------------------------------+-----------------------------------+
                                     |
                   HTTPS / SSE / FormData | Server Functions (RPC)
                                     v
+------------------------------------------------------------------------+
|                       TanStack Start / Nitro Edge                      |
|  - Cloudflare Workers / Node Runtime                                   |
|  - SHA-256 IP Hashing & Salted Guest Token Hashing                     |
|  - Binary Header/Tail Validation + Sharp Image Normalization           |
|  - CPU Forensic Compute (2D Radix-2 FFT + 3x3 SRM High-Pass Residual)  |
+------------------+----------------------------------+------------------+
                   |                                  |
                   v                                  v
+------------------------------------+   +-------------------------------+
|         AI Gateway Engine          |   |       Supabase Database       |
|  - Text Responses SSE Stream       |   |  - scans table                |
|  - Vision Chat Completions (JSON)  |   |  - scan_quota_claims table    |
|  - Signal Applicability Filter     |   |  - file_assets table          |
+------------------------------------+   +---------------+---------------+
                                                         |
                                                         v
                                         +-------------------------------+
                                         |    Private Supabase Storage   |
                                         |  - origin-assets bucket       |
                                         |  - 7-day retention policy     |
                                         |  - Daily cron cleanup worker  |
                                         +-------------------------------+
```

## Core Architecture

### 1. Server Rendering and Routing

TanStack Start and Nitro power client hydration, server-side rendering, and type-safe RPC calls across `/`, `/analyze`, `/history`, `/scans/$id`, and the internal `/evaluation` research route.

### 2. Text and Image Inference Pipelines

- **Text Analysis (`analyzeText`)**: Streams tokens from the AI Gateway Responses API, parses JSON chunks with Zod, highlights passages, and persists results before returning.
- **Image Analysis (`analyzeImage`)**: Validates file extensions, magic bytes, trailer bytes, and pixel bounds (`<= 40 MP`, `<= 10 MB`), normalizes color space to sRGB with Sharp, computes structural, 2D-FFT spectral, and SRM noise-residual features on CPU (`src/lib/forensic-compute.ts`), detects content modality (`src/lib/image-metrics.ts`), queries the multimodal gateway with OTPM token bounds, and filters inapplicable signals before persistence.
- **Report Export**: Builds structured Markdown reports and real binary PDF documents (`pdf-lib`) containing file metadata, measured metrics, unmeasured exclusions (PRNU/HSM), all 40 security controls, and all 14 negative test boundaries.

### 3. Benchmark Governance and Optional GPU Backend

- `src/lib/benchmark-dataset.ts` validates JSON manifests with strict SHA-256 checks and blocks verified ground-truth flags on `unknown` labels.
- `src/lib/image-benchmark.ts` calculates confusion matrices, ROC-AUC, PR-AUC, stratified breakdowns, Pearson feature collinearity warnings (`|r| >= 0.85`), and sample-gated calibration audits (`>= 50` binary samples, `>= 20` per class).
- `src/lib/forensic-compute.ts` runs all frequency and noise-residual transforms on CPU by default and reads `FORENSIC_GPU_SERVICE_URL` when a remote CUDA service is available.

### 4. Identity, Quotas, and Ephemeral Storage

- Authenticated accounts resolve via Supabase Auth `user_id`; anonymous sessions use a salted hash `SHA-256('guest:' + guestToken)` stored in `guest_token_hash`.
- Quotas run server-side in `src/lib/scans.server.ts` using `ip_hash` and `scan_quota_claims`.
- Uploaded image binaries live in the private `origin-assets` bucket with a 7-day `expires_at` timestamp and automatic cleanup on processing failures.
