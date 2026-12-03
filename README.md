# Origin AI

[![CI](https://github.com/MRINALPRAKASHFSD/Origin_AI/actions/workflows/ci.yml/badge.svg)](https://github.com/MRINALPRAKASHFSD/Origin_AI/actions/workflows/ci.yml)
[![Security Scan](https://github.com/MRINALPRAKASHFSD/Origin_AI/actions/workflows/security.yml/badge.svg)](https://github.com/MRINALPRAKASHFSD/Origin_AI/actions/workflows/security.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Origin AI is a forensic analysis app for text and images built with TanStack Start, Nitro, and React 19. It inspects submitted passages and uploaded images for signs of synthetic generation, records evidence signals with explicit uncertainty bounds, and exports Markdown and PDF verification reports.

All AI Gateway requests, image decoding, storage writes, and database reads happen inside server functions. Client browsers never hold model API keys or Supabase service-role credentials.

---

## Architecture Overview

```
[ Client Browser ]
  │  React 19 / TanStack Router
  │  Radix UI + Tailwind CSS v4
  │  Browser Guest Token (localStorage)
  ▼
[ Nitro Edge / TanStack Start ]
  │  Server Functions (RPC)
  │  SHA-256 IP Hashing & Guest Token Salt
  │  Quota Enforcement & Sliding Window
  │  Sharp Normalization + 2D-FFT & SRM Pixel Metrics
  ├──► [ AI Gateway Engine ] ──► Text Streaming SSE & Vision JSON
  ├──► [ Supabase PostgreSQL ] ──► Scans, Claims, Assets
  └──► [ Private Object Storage ] ──► origin-assets (7-Day TTL)
```

Read our [Architecture Guide](docs/architecture.md) for details on edge execution, image metric instrumentation, stream parsing, and database transactions.

---

## Features

- **Text & Passage Analysis**: Streams passage likelihood scores, confidence ratings, and stylistic signal breakdowns through server-side SSE.
- **Modality-Aware Image Forensics**: Normalizes JPEG, PNG, and WebP images with Sharp, computes RGB channel stats, Shannon entropy, Laplacian variance, 2D Radix-2 FFT spectral ratios, and 3x3 SRM noise residuals, then classifies modality (`photograph`, `digital_illustration`, `vector_graphic`, `screenshot`, `scanned_document`, `mixed_media`) before scoring applicable signals.
- **Security Matrix & Negative Testing**: Audits 40 security controls and 14 failure-boundary scenarios interactively inside scan reports.
- **PDF & Markdown Report Export**: Generates multi-page forensic PDF reports using `pdf-lib` alongside plain Markdown verification reports.
- **Offline Benchmark & `/evaluation` Dashboard**: Validates dataset manifests with SHA-256 checksums, measures ROC-AUC/PR-AUC and feature collinearity (`|r| >= 0.85`), enforces sample-size gates for calibration (`>= 50` binary samples, `>= 20` per class), and runs on CPU by default with an optional `RemoteGpuComputeBackend` hook.
- **Zero-Knowledge Guest Sessions**: Hashes browser tokens with SHA-256 on the server before querying `scans` or `file_assets`, and enforces daily sliding-window quotas per `ip_hash` or `user_id`.

---

## Getting Started

### Prerequisites

- Node.js 22+ (or Bun 1.2+)
- A Supabase project with PostgreSQL and a private `origin-assets` storage bucket

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/MRINALPRAKASHFSD/Origin_AI.git
   cd Origin_AI
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Set up environment variables:

   ```bash
   cp .env.example .env
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Environment Variables

| Variable                        | Scope           | Description                                                       |
| ------------------------------- | --------------- | ----------------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Client & Server | Public Supabase endpoint URL                                      |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client & Server | Public Supabase anonymous key                                     |
| `VITE_SUPABASE_PROJECT_ID`      | Client & Server | Supabase project identifier                                       |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server Only     | Administrative key for server functions                           |
| `AI_GATEWAY_API_KEY`            | Server Only     | Access token for AI Gateway inference                             |
| `AI_GATEWAY_IMAGE_MODEL`        | Server Only     | Optional vision model override (defaults to `qwen/qwen3.8-27b`)   |
| `AI_GATEWAY_IMAGE_MAX_TOKENS`   | Server Only     | Optional completion cap override (defaults to `950` on Groq OTPM) |
| `FORENSIC_GPU_SERVICE_URL`      | Server Only     | Optional remote CUDA inference endpoint; CPU runs when unset      |
| `ASSET_CLEANUP_CRON_SECRET`     | Server Only     | Bearer token authorizing the asset pruning job                    |

---

## Quality and Verification

Run local checks before committing:

```bash
# Code formatting check
npm run format

# ESLint check
npm run lint

# TypeScript typecheck
npx tsc --noEmit

# Vitest test suite
npm run test

# Reproducible image benchmark CLI
npm run benchmark -- --include-transforms

# Production build check
npm run build
```

---

## Project Structure

```
Origin_AI/
├── .github/                   # PR templates, issue forms, dependabot
├── docs/                      # Architecture, API, database, deployment, security docs
├── drizzle/                   # Drizzle ORM schemas and SQL migrations
├── scripts/                   # Benchmark CLI and database utility scripts
├── test/fixtures/             # Labeled image test fixtures and manifest JSON
├── workflows/                 # CI/CD, CodeQL, and release workflow definitions
├── src/
│   ├── components/            # UI components, Radix primitives, Security Matrix
│   ├── hooks/                 # Custom React hooks
│   ├── integrations/          # Supabase client adapters
│   ├── lib/                   # Server functions, image metrics, PDF composer, benchmark runner
│   ├── routes/                # TanStack Start routes (/analyze, /scans/$id, /evaluation)
│   └── test/                  # Vitest unit, UI, PDF, and benchmark suites
└── public/                    # Static assets
```

---

## Contributing

See our [Contributing Guide](CONTRIBUTING.md) and [Code of Conduct](CODE_OF_CONDUCT.md).
