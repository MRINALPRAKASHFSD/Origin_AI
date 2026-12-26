<div align="center">

![Origin AI Logo](public/brand/origin-ai-logo.png)

# ORIGIN AI

**Multimodal AI Content Verification & Digital Forensics**

An open-source platform exploring evidence-based verification of digital content through AI-assisted inspection, digital image forensics, integrity verification, and transparent reporting.

[![License: MIT](https://img.shields.io/badge/License-MIT-C8FF4D.svg?style=flat-square&labelColor=121417)](LICENSE)
[![Program: ECWoC '27](https://img.shields.io/badge/Program-ECWoC_'27-C8FF4D.svg?style=flat-square&labelColor=121417)](#open-source-contributions)
[![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?style=flat-square&labelColor=121417)](tsconfig.json)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?style=flat-square&labelColor=121417)](package.json)
[![TanStack Start](https://img.shields.io/badge/Framework-TanStack_Start-EAE7E0.svg?style=flat-square&labelColor=121417)](vite.config.ts)
[![Testing: Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18.svg?style=flat-square&labelColor=121417)](vitest.config.ts)

[Overview](#project-overview) · [Architecture](#architecture-and-workflow) · [Core Features](#core-features) · [Screenshots](#screenshots-and-visual-assets) · [Quick Start](#installation-and-quick-start) · [Research](#research-and-methodology) · [Contributing](#open-source-contributions) · [FAQ](#faq)

</div>

---

## Project Overview

Origin AI investigates how web applications and research pipelines can surface structured forensic evidence when examining digital text and images, instead of presenting opaque percentage scores as definitive proof of authorship.

Built on **TanStack Start**, **Nitro**, **React 19**, **Sharp**, and **Supabase PostgreSQL**, the platform isolates all binary validation, pixel measurement, object storage writes, and AI Gateway inference strictly inside server functions.

### Why Single Detectors Fall Short

1. **No isolated signal is conclusive**: Missing EXIF metadata happens routinely when social platforms re-encode genuine camera photographs, while modern text-to-image and composite tools produce sharp typography and plausible lighting.
2. **Domain assumptions break across image classes**: Applying camera depth-of-field or sensor-grain assumptions to screenshots, UI captures, or vector logos creates misleading artifacts.
3. **Correlated features inflate confidence**: Aggregating multiple related spatial metrics (for example RGB standard deviation, Laplacian variance, and edge density) without dampening double-counts underlying image contrast.
4. **Uncalibrated scores are not probabilities**: A model confidence value or heuristic index should never be presented as an empirical false-positive rate without validation on a labeled, multi-source dataset.

Origin AI is built for software engineers, AI/ML researchers, security reviewers, digital forensics students, and open-source contributors collaborating on transparent verification workflows.

---

## Problem Statement

Generative language models and multimodal diffusion systems have made synthetic text and realistic visual composites inexpensive to generate and alter at scale:

- **Metadata alone fails**: File containers can be stripped, re-saved, or forged without leaving trustworthy provenance chains.
- **Cross-generator brittleness**: Detection heuristics tuned on one generator or lossless PNGs degrade when images undergo JPEG compression, resizing, cropping, or screenshot capture.
- **Dual error risks**: Both **false positives** (flagging genuine human photography or writing as synthetic) and **false negatives** (missing synthetic composites) carry real costs.
- **Need for verifiable auditing**: Verification tools should state _what_ was measured, _what_ could not be measured (`NOT MEASURED` / `NOT APPLICABLE`), and _where_ calibration data is missing rather than fabricating certainty.

Origin AI is **not** a universal truth detector. It is a forensic inspection and research verification workbench designed around explicit limitations, auditability, and reproducible evaluation.

---

## Vision and Objectives

Origin AI has been selected as an approved project for **Elite Coders Winter of Code 2027 (ECWoC '27)**, maintained by **Mrinal Prakash**. The project separates production features from active research goals:

- **Evidence-driven verification** (Implemented): Separates direct measurements, visual interpretation, security boundary checks, and unavailable instrumentation in every report.
- **Modality-aware analysis** (Implemented for text and images): Classifies images by content type before evaluating forensic categories so invalid priors are skipped cleanly.
- **Reproducible benchmarking** (Experimental prototype): Builds versioned datasets with verified provenance, transformation robustness slices, and sample-size calibration gates (`>= 50` binary samples, `>= 20` per class).
- **CPU-first, GPU-optional compute** (Implemented architecture): Runs spectral and residual extraction natively on standard CPUs while keeping an external CUDA/Triton HTTP adapter modular (`FORENSIC_GPU_SERVICE_URL`).
- **Expanded modalities** (Planned): Connects verification pipelines for uploaded video and multi-page documents instead of UI stubs.
- **Camera sensor forensics and learned detectors** (Planned research): Evaluates PRNU fixed-pattern noise, wavelet models, and Vision Transformer backbones against diverse labeled benchmarks.

---

## Architecture and Workflow

### High-Level System Architecture

```mermaid
flowchart TB
    Browser["Client Browser (React 19, TanStack Router, Radix UI)"]
    Guest["Browser Guest Token (localStorage UUID)"]
    Edge["TanStack Start / Nitro Server Functions"]
    Val["Binary Magic Header/Tail + 40 MP Guard"]
    Norm["Sharp sRGB Normalization + CPU Pixel Compute"]
    Spectral["CPU Forensics (2D-FFT + 3x3 SRM Residual)"]
    Gateway["AI Gateway (Text SSE + Vision JSON)"]
    OptionalGPU["Optional Remote GPU Backend (FORENSIC_GPU_SERVICE_URL)"]
    DB[("Supabase PostgreSQL: scans, scan_quota_claims, file_assets")]
    Bucket[("Private Storage: origin-assets (7-Day TTL)")]

    Guest --> Browser
    Browser -->|"HTTPS FormData / RPC"| Edge
    Edge --> Val
    Val --> Norm
    Norm --> Spectral
    Spectral -.->|"Fallback to CPU when unset"| OptionalGPU
    Edge -->|"Server API Key Only"| Gateway
    Edge -->|"SHA-256 IP & Guest Token Hash"| DB
    Edge -->|"Private Upload & Cleanup"| Bucket
```

### Content Verification Pipeline

```mermaid
flowchart LR
    Input["Content Input (Text or Image)"]
    Check["Validation & Bounds (10 MB / 40 MP / Magic Bytes)"]
    Proc["Modality Processing (Sharp Decode / Text Segmentation)"]
    Extract["Feature Extraction (Stats, dHash, 2D-FFT, SRM Residual)"]
    Modality["Modality Gate (Applicable / Not Applicable / Not Measured)"]
    Infer["AI Gateway Analysis (SSE Stream or Vision JSON)"]
    Aggregate["Correlation Dampening & Abstention Rules"]
    Report["Verification Report (Interactive UI + Markdown + pdf-lib PDF)"]
    Planned["Video & Document Analyzers (Planned: UI Stub Only)"]

    Input --> Check
    Check --> Proc
    Proc --> Extract
    Extract --> Modality
    Modality --> Infer
    Infer --> Aggregate
    Aggregate --> Report
    Input -.->|"Accepted Formats Displayed Only"| Planned
```

### Benchmark & Experiment Pipeline (`Experimental`)

```mermaid
flowchart LR
    Manifest["JSON Dataset Manifest + SHA-256 Checksums"]
    Validate["validateBenchmarkManifest (Blocks unknown + labelVerified=true)"]
    Transforms["Deterministic Transforms (jpeg_q75, jpeg_q50, resize_50pct, crop_center)"]
    Runner["runForensicExperiment (cpu-ts-v1 Baseline)"]
    Metrics["Stratified ROC-AUC, PR-AUC, FPR/FNR & Collinearity Audit"]
    Gate{"Calibration Gate (>=50 samples, >=20/class)"}
    Pass["Calibration Bins & ECE/Brier"]
    Hold["Explicitly Unsupported / Uncalibrated"]

    Manifest --> Validate
    Validate --> Transforms
    Transforms --> Runner
    Runner --> Metrics
    Metrics --> Gate
    Gate -->|"Met"| Pass
    Gate -->|"Not Met"| Hold
```

---

## Core Features

| Category                                           | Capability & Technical Details                                                                                                                                                          | Module(s)                                                                                                                                                        | Status                       |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **AI Text Verification**                           | Server-side SSE streaming analysis (`200` to `20,000` chars), passage-level segmentation, stylometric markers, correlation dampening, and 26-section reports                            | `src/lib/ai-gateway.ts`, `src/lib/analyze.functions.ts`, `src/lib/verification-report.ts`                                                                        | **Implemented**              |
| **Upload Hardening & Decompression Guard**         | Validates extension/MIME parity, file magic headers, trailing EOF markers, `10 MB` cap, `16×16` min bounds, and `40 MP` (`16,384 px`) limit                                             | `src/lib/file-validation.ts`, `src/lib/image-normalization.ts`                                                                                                   | **Implemented**              |
| **Image Integrity & Perceptual Similarity**        | Computes cryptographic **SHA-256** digest from raw uploaded bytes and 64-bit grayscale difference hash (**dHash**) for similarity checks                                                | `src/lib/image-normalization.ts`                                                                                                                                 | **Implemented**              |
| **Modality Classification & Applicability**        | Classifies `photograph`, `digital_illustration`, `vector_graphic`, `screenshot`, `scanned_document`, or `mixed_media`; enforces 5 metric applicability states                           | `src/lib/image-metrics.ts` (`v3.0.0`)                                                                                                                            | **Implemented**              |
| **Statistical & Spatial Pixel Metrics**            | Measures RGB channel means/stdevs, Shannon luminance entropy, 3×3 Laplacian variance, Sobel edge density, axis-aligned edge ratio, flat-block ratio, and 12-bit quantized palette count | `src/lib/image-metrics.ts`                                                                                                                                       | **Implemented**              |
| **Frequency-Domain (2D-FFT) & SRM Noise Residual** | Runs 64×64 bilinear Hann-windowed Cooley-Tukey 2D Radix-2 FFT (radial band energies, spectral roll-off, high-frequency & azimuthal ratios) and 3×3 SRM 2nd-order residual stats         | `src/lib/forensic-compute.ts`                                                                                                                                    | **Implemented**              |
| **Local Anomaly Scanner**                          | Windowed block Z-score (`z >= 3.5`) spatial deviation scanner with bounded region provenance; disabled cleanly on incompatible modalities                                               | `src/lib/image-metrics.ts`                                                                                                                                       | **Implemented**              |
| **Multimodal Image Gateway & Schema Safety**       | Queries configured vision model with Groq OTPM token clamping (`950` tokens), automatic 429 limit retry, `null`-safe Zod parsing, and `inconclusive` abstention rules                   | `src/lib/image-gateway.ts`, `src/lib/image-analysis.validation.ts`                                                                                               | **Implemented**              |
| **Security Matrix UI & Failure Boundaries**        | Searchable, filterable verification matrix covering **40 security controls** across 7 categories and **14 negative-testing scenarios**                                                  | `src/components/ImageSecurityVerificationSection.tsx`, `src/lib/image-verification-report.ts`                                                                    | **Implemented**              |
| **PDF & Markdown Report Export**                   | Generates downloadable `.pdf` audit reports via `pdf-lib` (preserving all 40 controls, 14 boundaries, and metrics) plus `.md` exports                                                   | `src/lib/pdf-composer.ts`, `src/lib/image-report-pdf.ts`, `src/lib/text-report-pdf.ts`, `src/lib/report.ts`                                                      | **Implemented**              |
| **Zero-Knowledge Sessions & Quotas**               | Daily sliding-window quotas (`10`/day guest, `50`/day user, `3`/min per IP), `SHA-256` hashed IP/guest tokens, private `origin-assets` bucket (`7-day` TTL), and rollback on failure    | `src/lib/scans.server.ts`, `src/lib/assets.server.ts`, `drizzle/migrations/`                                                                                     | **Implemented**              |
| **Offline Benchmark Suite & `/evaluation` Route**  | Runs deterministic experiments over versioned manifests, measures ROC-AUC/PR-AUC, slices transforms, audits feature collinearity (`\|r\| >= 0.85`), and displays `/evaluation`          | `src/lib/benchmark-dataset.ts`, `src/lib/image-benchmark.ts`, `src/lib/forensic-experiment.ts`, `scripts/run-forensic-benchmark.ts`, `src/routes/evaluation.tsx` | **Experimental**             |
| **Remote GPU Acceleration Hook**                   | Typed `RemoteGpuComputeBackend` interface (`FORENSIC_GPU_SERVICE_URL`) designed for external CUDA/CNN/ViT inference with automatic CPU fallback                                         | `src/lib/forensic-compute.ts`                                                                                                                                    | **Partially Implemented**    |
| **PRNU Sensor Fingerprinting & HSM Attestation**   | Sub-pixel camera FPN / PRNU pattern correlation, deep wavelets, and hardware camera attestation                                                                                         | `src/lib/image-metrics.ts`, `src/routes/scans.$id.tsx`                                                                                                           | **Planned (`NOT MEASURED`)** |
| **Video & Document Analysis**                      | UI tabs accept metadata checks up to `200 MB` (video) and `20 MB` (document) while displaying an explicit unavailable state without uploading or faking results                         | `src/routes/analyze.tsx`                                                                                                                                         | **Planned**                  |

---

## Technology Stack

Verified directly against [`package.json`](package.json), [`vite.config.ts`](vite.config.ts), [`drizzle/migrations/`](drizzle/migrations/), and [`workflows/`](workflows/):

| Layer                           | Technologies                                                                                                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend**                    | React 19, TypeScript 5.8, TanStack Router, TanStack Start, TanStack React Query, Tailwind CSS v4, Radix UI, Lucide React, Sonner, Recharts                                                                          |
| **Backend**                     | Nitro (`cloudflare-module` preset / Node server functions), Zod schema validation, TypeScript                                                                                                                       |
| **Database**                    | Supabase PostgreSQL, Drizzle ORM / SQL migrations (`scans`, `scan_quota_claims`, `file_assets`)                                                                                                                     |
| **Authentication**              | Supabase Auth (`user_id` bearer JWT claims) + zero-knowledge guest session tokens (`SHA-256('guest:' + token)`)                                                                                                     |
| **Storage**                     | Supabase Storage private `origin-assets` bucket with signed access and 7-day expiration (`expires_at`)                                                                                                              |
| **AI / ML Gateways**            | OpenAI-compatible AI Gateway endpoints via server-side `fetch` (default text `openai/gpt-oss-20b`, default vision `qwen/qwen3.8-27b`, both configurable via environment variables); no local neural weights bundled |
| **Digital Forensics & Reports** | Sharp `0.35.5`, custom CPU `ForensicComputeBackend` (64×64 2D Radix-2 FFT + 3×3 SRM high-pass residual + dHash + SHA-256), `pdf-lib` `1.17.1`                                                                       |
| **Infrastructure**              | Cloudflare Workers / Wrangler (`.wrangler/` deploy output via Nitro), GitHub workflow definitions in `workflows/`                                                                                                   |
| **Testing & Tooling**           | Vitest `4.1`, Testing Library (`@testing-library/react`, `@testing-library/jest-dom`), `jsdom`, ESLint 9, Prettier 3.7, Vite 8, Bun / Node.js 22+                                                                   |

---

## Screenshots and Visual Assets

All application screenshots below were captured directly from the running Origin AI application and are stored locally under [`docs/assets/`](docs/assets/). Details on asset licensing appear in [`docs/ASSET_ATTRIBUTION.md`](docs/ASSET_ATTRIBUTION.md).

### Application Landing & Image Upload Workspace

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/home-landing.png" alt="Origin AI landing page showing forensic grid hero, mode selector for Text, Image, Video, and Document, and honest status badges" />
      <p align="center"><strong>Landing Page (<code>/</code>)</strong>: Forensic workspace entry showing supported workflows and principles.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/image-analyze.png" alt="Origin AI image analysis workspace showing drag-and-drop image upload rules for JPG, PNG, and WebP up to 10 MB" />
      <p align="center"><strong>Image Analysis Workspace (<code>/analyze?mode=image</code>)</strong>: Format bounds, private bucket note, and client-side metadata inspection.</p>
    </td>
  </tr>
</table>

### Forensic Verification Report & Research Evaluation

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/image-scan-report.png" alt="Origin AI live image forensic audit report showing executive verdict banner, PDF and Markdown download buttons, 40/40 verified security controls, and uncalibrated heuristic score label" />
      <p align="center"><strong>Image Verification Report (<code>/scans/$id</code>)</strong>: Live scan showing PDF/Markdown export actions, 40/40 verified security controls, and explicit uncalibrated heuristic labels. <em>Note how the crisp typography in this test poster caused the uncalibrated model to score it low on AI likelihood, illustrating why heuristic outputs must never be treated as ground truth.</em></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/evaluation-dashboard.png" alt="Origin AI internal /evaluation research dashboard displaying an amber experimental warning banner, dataset size of 16 samples, abstained baseline accuracy, unsupported calibration status, and stratified slice table" />
      <p align="center"><strong>Research Evaluation Dashboard (<code>/evaluation</code>)</strong>: Displays offline benchmark size, abstention rate, ROC/PR-AUC, sample-gated calibration status (<code>Unsupported</code> on N&lt;50), and transformation slices.</p>
    </td>
  </tr>
</table>

---

## Installation and Quick Start

### Prerequisites

- **Node.js 22+** or **Bun 1.2+** (`bun.lock` is committed; standard `npm` and `bun` scripts work)
- **Git**
- _(Optional for live scans and storage)_ A **Supabase** project with SQL migrations applied and an **AI Gateway API key** (e.g., Groq). Offline tests, UI checks, PDF generation tests, and the CPU benchmark CLI run **without** Supabase or API keys.

### Setup Steps

1. **Clone the repository**

   ```bash
   git clone https://github.com/MRINALPRAKASHFSD/Origin_AI.git
   cd Origin_AI
   ```

2. **Install dependencies**

   ```bash
   npm install
   # or
   bun install
   ```

3. **Configure environment variables safely**

   ```bash
   cp .env.example .env
   ```

   Populate `.env` with your own credentials (never commit `.env` or paste production secrets into code or issues):

   | Variable                                                           | Scope           | Required For                                  | Notes                                                  |
   | ------------------------------------------------------------------ | --------------- | --------------------------------------------- | ------------------------------------------------------ |
   | `VITE_SUPABASE_URL`                                                | Client & Server | Live auth & app runtime                       | Public Supabase project URL                            |
   | `VITE_SUPABASE_PUBLISHABLE_KEY`                                    | Client & Server | Live auth & app runtime                       | Supabase anon/publishable key                          |
   | `VITE_SUPABASE_PROJECT_ID`                                         | Client & Server | Live auth & app runtime                       | Supabase project ref ID                                |
   | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWKS_URL`   | Server Only     | Scan persistence, quota RPCs, private storage | Never expose service-role keys to `VITE_*` variables   |
   | `AI_GATEWAY_API_KEY`                                               | Server Only     | Live text & image scans                       | Bearer token for AI Gateway                            |
   | `AI_GATEWAY_URL`, `AI_GATEWAY_MODEL`                               | Server Only     | Text analysis gateway                         | Defaults to OpenAI-compatible Responses API            |
   | `AI_GATEWAY_IMAGE_URL`, `AI_GATEWAY_IMAGE_MODEL`                   | Server Only     | Image vision analysis                         | Defaults to Groq Chat Completions + `qwen/qwen3.8-27b` |
   | `AI_GATEWAY_IMAGE_MAX_TOKENS`, `AI_GATEWAY_IMAGE_REASONING_EFFORT` | Server Only     | Groq OTPM budget control                      | Defaults to `950` tokens and `none` reasoning effort   |
   | `FORENSIC_GPU_SERVICE_URL`                                         | Server Only     | Optional CUDA backend                         | Leave blank for standard CPU-only execution            |
   | `ASSET_CLEANUP_CRON_SECRET`                                        | Server Only     | Scheduled 7-day cleanup                       | Bearer secret for cron pruning endpoint                |

4. **Database and private storage setup (for live scans)**

   Apply the SQL migrations in [`drizzle/migrations/`](drizzle/migrations/) (`0000_migration.sql` through `0004_security_hardening.sql`) against your Supabase PostgreSQL instance, and create a private Supabase Storage bucket named `origin-assets` (no public URLs). See [`docs/database.md`](docs/database.md) for schema details.

5. **Run the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

6. **Run verification, benchmark, and production build commands**

   ```bash
   # TypeScript verification
   npx tsc --noEmit

   # Lint application source
   npx eslint src/

   # Check code & documentation formatting
   npx prettier --check README.md docs/ src/ scripts/*.ts

   # Execute Vitest unit & UI suites (CPU-only, no external APIs required)
   npm run test

   # Run offline forensic benchmark across repo fixtures + transforms
   npm run benchmark -- --include-transforms

   # Build client and Nitro server bundles
   npm run build
   ```

### Troubleshooting

- **`ESLint` reports formatting errors outside `src/`**: Run `npx eslint src/` when you have local untracked editor directories such as `.cursor/` or `.github/skills/`, since root `npm run lint` (`eslint .`) scans dotfiles unless excluded.
- **Groq vision returns HTTP 429 on `qwen/qwen3.8-27b`**: Ensure `AI_GATEWAY_IMAGE_MAX_TOKENS` stays at or below your tier's Output Tokens Per Minute ceiling (default `950`) and `AI_GATEWAY_IMAGE_REASONING_EFFORT=none` is used so hidden thinking tokens do not exhaust output quota.
- **Missing database / live inference in local tests**: Two Supabase integration specs (`quota.integration.test.ts` and `file-infrastructure.integration.test.ts`) automatically skip when live Supabase environment variables are absent.

---

## Project Structure

```text
Origin_AI/
├── .github/
│   ├── ISSUE_TEMPLATE/             # Bug, feature, research, and documentation templates
│   ├── dependabot.yml              # Dependency update schedule
│   └── pull_request_template.md    # Pull request verification checklist
├── docs/
│   ├── assets/                     # Original SVG logo & verified application screenshots
│   ├── ASSET_ATTRIBUTION.md        # Code, graphic, fixture, and model licensing ledger
│   ├── api.md                      # Server function payloads and security constraints
│   ├── architecture.md             # System topology and pipeline responsibilities
│   ├── database.md                 # PostgreSQL tables and migration reference
│   ├── deployment.md               # Nitro + Cloudflare Workers deployment notes
│   └── security.md                 # Threat mitigation and isolation controls
├── drizzle/
│   └── migrations/                 # PostgreSQL schema, quota RPC, and asset retention SQL
├── public/
│   ├── brand/                      # Official Origin AI logos, dark/light variants, icon, and OG banner
│   ├── favicon.ico                 # Multi-resolution browser favicon
│   ├── site.webmanifest            # Web app manifest metadata
│   └── robots.txt
├── scripts/
│   ├── build_git_history.py        # Repository setup automation utility
│   └── run-forensic-benchmark.ts   # Reproducible offline benchmark CLI
├── src/
│   ├── components/
│   │   ├── ImageSecurityVerificationSection.tsx  # 40-control matrix & 14 boundary scenarios
│   │   ├── SiteHeader.tsx          # Navigation bar and auth session controls
│   │   └── ui/                     # Accessible Radix UI primitives
│   ├── integrations/supabase/      # Client auth storage and server-only admin wrappers
│   ├── lib/
│   │   ├── forensic-compute.ts     # CPU 2D-FFT, 3x3 SRM residual, & optional GPU adapter
│   │   ├── image-metrics.ts        # Modality classifier, stats, Z-score anomalies, taxonomy
│   │   ├── image-normalization.ts  # 40 MP guard, Sharp sRGB raster, SHA-256 & dHash
│   │   ├── image-gateway.ts        # Vision API gateway + OTPM retry logic
│   │   ├── image-benchmark.ts      # ROC/PR curves, calibration gate, collinearity audit
│   │   ├── benchmark-dataset.ts    # Manifest validation & deterministic image transforms
│   │   ├── forensic-experiment.ts  # Reproducible experiment runner & diff comparison
│   │   ├── pdf-composer.ts         # Multi-page table & layout composer (pdf-lib)
│   │   ├── image-report-pdf.ts     # Full image verification PDF builder
│   │   ├── text-report-pdf.ts      # Text verification PDF builder
│   │   ├── scans.server.ts         # Server-only quotas & salted ownership checks
│   │   └── ...                     # Text gateway, validation schemas, Markdown dispatchers
│   ├── routes/
│   │   ├── index.tsx               # Landing page (/)
│   │   ├── analyze.tsx             # Text, Image, Video (planned), Document (planned) UI
│   │   ├── history.tsx             # User/guest scan archive (/history)
│   │   ├── auth.tsx                # Supabase authentication (/auth)
│   │   ├── evaluation.tsx          # Internal offline benchmark dashboard (/evaluation)
│   │   └── scans.$id.tsx           # 6-tab scan report, security matrix, PDF/MD export
│   └── test/                       # Unit, PDF, React UI, and benchmark test suites
├── test/fixtures/
│   ├── benchmark-manifest.json     # Provenance manifest for repo fixture images
│   └── images/                     # Sample PNG/JPEG test & corrupt boundary inputs
└── workflows/                      # CI, CodeQL security scan, and release YAML templates
```

---

## Research and Methodology

Origin AI treats content verification as **multi-signal forensic evidence gathering** rather than binary oracle prediction:

### 1. Classical & Statistical Image Measurements (`v3.0.0`)

On every decoded image resized cleanly into an analysis raster (`<= 512 px` per side in sRGB), [`src/lib/image-metrics.ts`](src/lib/image-metrics.ts) and [`src/lib/forensic-compute.ts`](src/lib/forensic-compute.ts) compute:

- **Channel & Entropy Statistics**: Per-channel RGB mean/standard deviation, 12-bit quantized palette count (`quantizedColorCount`), flat 8×8 block ratio, and ITU-R BT.709 luminance Shannon entropy (bits per pixel).
- **Spatial & Edge Derivatives**: 3×3 discrete Laplacian variance (`laplacianVariance`, treated strictly as spatial variation/sharpness rather than camera grain proof) and Sobel gradient edge density plus axis-aligned edge ratio.
- **2D Frequency Spectrum (`2D-FFT`)**: Bilinear-resampled 64×64 separable 2D Hann-windowed, DC-subtracted Cooley-Tukey Radix-2 FFT binned across 8 isotropic Nyquist radial rings, extracting `highFreqEnergyRatio`, `spectralRollOff`, `azimuthalPeakRatio`, and log ring energies.
- **Noise Residual (`3×3 SRM High-Pass`)**: Second-order spatial high-pass residual computing `residualVariance`, `residualStdDev`, `residualMeanAbs`, and excess-style fourth-moment `residualKurtosis`.
- **Integrity & Perceptual Similarity**: Cryptographic `SHA-256` digest of exact source bytes plus 64-bit grayscale `dHash` for perceptual near-duplicate lookup.

### 2. Modality-Aware Applicability & Correlation Control

Every metric is gated by detected image class (`photograph`, `digital_illustration`, `vector_graphic`, `screenshot`, `scanned_document`, `mixed_media`, `unknown`) with explicit states: `applicable`, `partially_applicable`, `not_applicable`, `not_measured`, or `insufficient_data`.

Correlated scalar observations (for instance, `rStdev`, `gStdev`, and `bStdev`, or `laplacianVariance` and `residualVariance`) are flagged by the feature audit (`|r| >= 0.85`) and dampened in `aggregateEvidenceSignals` so redundant observations cannot stack as independent evidence.

### 3. Benchmarking, Calibration, and Uncertainty Semantics

- **Offline pixel baseline abstains**: Without a large verified benchmark or multimodal classifier, standalone scalar statistics return `inconclusive` (`50/100`) instead of claiming synthetic authorship.
- **Calibration gate**: [`evaluateCalibration`](src/lib/image-benchmark.ts) refuses to mark probability calibration supported unless `>= 50` decisive binary samples and `>= 20` samples per class are present (`calibrationSupported: false` on current 4-asset micro-corpus).
- **Score terminology**: User reports label `ai_likelihood` explicitly as an **Uncalibrated Heuristic Index** and mark live empirical benchmark accuracy as `PENDING_LABELED_DATASET` until validated externally.

---

## CPU-First and GPU-Optional Architecture

Origin AI does **not** require a dedicated NVIDIA GPU (including RTX workstations, DGX systems, or GB10 hardware) to run, test, develop, or contribute:

- **Canonical CPU Execution (`cpu-ts-v1`)**: All decoding checks, Sharp sRGB normalization, 64×64 2D Radix-2 FFT, 3×3 SRM high-pass residual filtering, local Z-score anomaly scanning, PDF composition, and benchmark experiments execute deterministically on standard CPU laptops using Node.js or Bun.
- **Optional Remote GPU Adapter (`remote-nvidia-cuda-v1`)**: `RemoteGpuComputeBackend` in [`src/lib/forensic-compute.ts`](src/lib/forensic-compute.ts) defines a clean HTTP contract (`POST ${FORENSIC_GPU_SERVICE_URL}/v1/forensics/extract`) for future CUDA/Triton CNN, Vision Transformer, or large-patch PRNU workloads. When `FORENSIC_GPU_SERVICE_URL` is unset or unreachable, execution falls back silently to `cpu-ts-v1`.
- **Memory & Bounded Computation**: Decompression limits (`40 MP` / `16,384 px`), inference byte caps (`MAX_INFERENCE_BYTES = 1.5 MB`), and `<= 512 px` metric rasters prevent memory spikes on contributor machines.

---

## Research Limitations and Responsible Use

Users, reviewers, and researchers should account for the following documented limitations:

- **Micro-corpus scale**: The committed repository corpus (`origin-ai-repo-micro-corpus@1.0.0`) contains `4` base assets (`3` decodable images plus `1` intentionally corrupt failure-boundary file, expanded to `16` evaluation rows across transforms). It verifies pipeline reproducibility and regressions rather than generalizable population accuracy.
- **Uncalibrated verdicts**: Vision gateway scores reflect contextual qualitative reasoning by upstream multimodal LLMs rather than statistically calibrated probabilities (`calibrated: false`).
- **Transformation sensitivity**: Aggressive social-media JPEG recompression (`jpeg_q50`), downscaling, cropping, and screen captures alter noise residuals and can shift heuristic modality boundaries (for example, pushing clean vector artwork toward `mixed_media` after lossy JPEG quantization).
- **Modern generator evolution**: Legible typography, realistic shadows, or clean illustrations can lead multimodal models to false-negative assessments (as shown directly in the `image-scan-report.png` screenshot above), while heavy Lightroom/mobile computational photography can trigger false-positive smoothness signals.
- **Not a forensic legal authority**: Origin AI results are investigative indicators only and must never serve as standalone proof for academic discipline, employment decisions, or legal proceedings.

---

## Roadmap

Statuses below reflect verified implementation state in the codebase:

### Foundation

- [x] **Implemented**: Server-isolated TanStack Start + Nitro runtime, Supabase auth/guest hashing, sliding-window quotas, and 7-day private storage TTL
- [x] **Implemented**: Strict binary upload validation (`10 MB` cap, `40 MP` decompression guard, magic headers & tail checks)
- [ ] **Partially Implemented**: Move CI, CodeQL, and Release workflows from [`workflows/`](workflows/) into `.github/workflows/` so GitHub Actions executes automatically on PRs

### Forensic Analysis

- [x] **Implemented**: Deterministic pixel stats, Shannon entropy, Laplacian variance, Sobel edge metrics, modality classification, and 5 applicability states (`v3.0.0`)
- [x] **Implemented**: CPU 2D Radix-2 FFT spectral analysis and 3×3 SRM high-pass noise residual extraction (`cpu-ts-v1`)
- [ ] **Planned**: Sub-pixel camera PRNU fixed-pattern noise dataset preparation and wavelet residual extractors

### AI Detection & Multimodal Verification

- [x] **Implemented**: Streaming SSE text analysis (`analyzeText`) and multimodal JSON vision analysis (`analyzeImage`) with correlation dampening
- [ ] **Planned**: Connected server-side detection pipelines and verification reports for Video (`<= 200 MB`) and Document (`<= 20 MB`) tabs

### Benchmarking & Research

- [x] **Experimental**: Manifest governance (`benchmark-dataset.ts`), ROC/PR/calibration-gate evaluation (`image-benchmark.ts`), CLI runner (`run-forensic-benchmark.ts`), and `/evaluation` route
- [ ] **Planned**: Multi-source, openly licensed labeled evaluation corpus (`50` to `500+` independent assets per class) for empirical calibration (Platt / temperature scaling)
- [ ] **Partially Implemented**: External Python/CUDA inference service wired to `FORENSIC_GPU_SERVICE_URL` for CNN/ViT artifact detectors

### Developer Experience & Community

- [x] **Implemented**: Automated Vitest unit, PDF, and Security Matrix UI tests plus multi-page PDF and Markdown export
- [x] **Implemented**: ECWoC '27 contributor documentation, issue/PR templates, `docs/ASSET_ATTRIBUTION.md`, and [ECWoC '27 Development Roadmap](docs/roadmap/README.md)
- [x] **Implemented (Wave 1)**: Published the first 10 ECWoC '27 tasks (`#15` to `#24`) to [GitHub Issues](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues) across milestones M1, M3, and M4; Waves 2 to 4 remain tracked in [`docs/roadmap/`](docs/roadmap/README.md)

---

## Open-Source Contributions

Origin AI welcomes contributors from **Elite Coders Winter of Code 2027 (ECWoC '27)** and the wider open-source community across:

- **TypeScript / Full-Stack Engineering** (TanStack Start, Nitro, Supabase RPCs)
- **Digital Forensics & Computer Vision** (FFT/DCT, noise residuals, transformation invariance)
- **AI / ML Benchmarking & Calibration** (dataset manifests, ROC/ECE tooling, CNN/ViT adapters)
- **Frontend & UI / UX** (React 19, Tailwind CSS v4, accessibility, data visualizations)
- **Testing & QA** (Vitest unit/integration tests, failure boundaries, PDF verification)
- **Security Engineering & Documentation** (upload bounds, secret isolation, attribution & tutorials)

### Contribution Process

1. Explore the codebase and read [Contributing Guidelines](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md), and the [ECWoC '27 Development Roadmap](docs/roadmap/README.md).
2. Browse open tasks in [GitHub Issues](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues) (filter by `ECWoC 2027` or `good first issue`), or file a new report using our issue templates.
3. Comment on the issue to request assignment and wait for maintainer confirmation before starting substantial work so efforts do not overlap.
4. Fork the repository or create a feature branch (`feat/...`, `fix/...`, `research/...`, `docs/...`, `test/...`).
5. Implement changes while preserving CPU fallback and server-only secret isolation.
6. Add or update unit tests and documentation (including [`docs/ASSET_ATTRIBUTION.md`](docs/ASSET_ATTRIBUTION.md) for any new visual asset).
7. Run local checks (`npx tsc --noEmit`, `npx eslint src/`, `npm run test`, `npm run benchmark -- --include-transforms`, `npm run build`).
8. Submit a Pull Request using the [PR template](.github/pull_request_template.md) and respond to maintainer review feedback.

**Quick Links:** [Issues](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues) · [Pull Requests](https://github.com/MRINALPRAKASHFSD/Origin_AI/pulls) · [Contributing Guide](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Security Policy](SECURITY.md) · [MIT License](LICENSE)

---

## Good First Issues

Wave 1 of the ECWoC '27 backlog is live in [GitHub Issues](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22), including all 8 Good First Issues and critical infrastructure tasks (`#15` to `#24`). Comment on any open issue and wait for maintainer assignment before starting work. Future Waves 2 to 4 are documented in the [ECWoC '27 Development Roadmap](docs/roadmap/README.md).

| GitHub Issue                                                   | Roadmap Spec                                                                                             | Focus Area                                                                           | Priority |
| :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- | :------- |
| [#15](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/15) | [`001`](docs/roadmap/issues/001-move-github-workflows-and-fix-ci-pipeline.md)                            | Move CI/CodeQL workflows into `.github/workflows/` & fix ESLint scope                | `P0`     |
| [#20](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/20) | [`004`](docs/roadmap/issues/004-remediate-npm-dependency-advisories-and-add-audit-gate.md)               | Upgrade vulnerable dependencies & remove silent audit pass _(CI gate follows `#15`)_ | `P0`     |
| [#16](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/16) | [`002`](docs/roadmap/issues/002-update-landing-page-and-nav-for-live-capabilities.md)                    | Update homepage live mode status (`Image` -> `Available`) & navigation               | `P1`     |
| [#19](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/19) | [`015`](docs/roadmap/issues/015-split-monolithic-scan-report-route-into-modular-components.md)           | Modularize `src/routes/scans.$id.tsx` into report components                         | `P2`     |
| [#21](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/21) | [`014`](docs/roadmap/issues/014-add-radial-fft-spectrum-and-residual-charts-to-scan-reports.md)          | Visualize 2D-FFT radial spectrum with Recharts _(wire into report after `#19`)_      | `P2`     |
| [#22](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/22) | [`016`](docs/roadmap/issues/016-add-roc-pr-and-calibration-plots-to-evaluation-dashboard.md)             | Plot ROC, Precision-Recall & reliability curves on `/evaluation`                     | `P2`     |
| [#23](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/23) | [`018`](docs/roadmap/issues/018-add-password-reset-and-session-error-handling-on-auth-page.md)           | Add forgot-password recovery & redirect validation on `/auth`                        | `P2`     |
| [#24](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues/24) | [`024`](docs/roadmap/issues/024-write-architecture-onboarding-and-forensic-method-contributor-guides.md) | Write contributor cookbooks under `docs/guides/`                                     | `P2`     |

Non-beginner Wave 1 blockers (`#17` Drizzle `0004` migration sync, `#18` `analysis_jobs` background worker) are also open in [GitHub Issues](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues).

---

## Community and Maintainers

- **Project Administrator & Maintainer**: **Mrinal Prakash** ([@MRINALPRAKASHFSD](https://github.com/MRINALPRAKASHFSD))
- **Program**: Selected project for **Elite Coders Winter of Code 2027 (ECWoC '27)**
- **Primary Collaboration Channel**: [GitHub Issues](https://github.com/MRINALPRAKASHFSD/Origin_AI/issues) and [Pull Requests](https://github.com/MRINALPRAKASHFSD/Origin_AI/pulls) _(GitHub Discussions is currently disabled in repository settings)_
- **Security Disclosures**: Follow [`SECURITY.md`](SECURITY.md) to report vulnerabilities privately rather than opening public issues.

---

## License and Legal Clarity

- **Source Code & Documentation**: Licensed under the **[MIT License](LICENSE)** (`Copyright (c) 2026 MRINAL PRAKASH`).
- **Original Graphics & App Screenshots**: The official Origin AI logos (`public/brand/*`, `public/favicon.ico`) and the local UI screenshots in `docs/assets/` are original project assets distributed with the repository under MIT terms.
- **Third-Party Assets, Fixtures & External Models**: The MIT code license does **not** grant commercial or redistribution rights over third-party trademarks, external test images in `test/fixtures/images/`, external benchmark datasets, or upstream AI model weights. Full provenance and restrictions are tracked in **[`docs/ASSET_ATTRIBUTION.md`](docs/ASSET_ATTRIBUTION.md)**.

---

## FAQ

<details>
<summary><strong>What is Origin AI?</strong></summary>
<p>Origin AI is an open-source digital content forensics workbench built with TanStack Start, Nitro, React 19, Sharp, and Supabase. It combines deterministic pixel/spectral measurements, modality-aware heuristics, AI Gateway analysis, security boundary auditing, and PDF/Markdown reporting.</p>
</details>

<details>
<summary><strong>Does it require a GPU?</strong></summary>
<p>No. All image normalization, pixel statistics, 64×64 2D Radix-2 FFT spectral ratios, 3×3 SRM noise residuals, PDF export, tests, and offline benchmarks execute natively on CPU (<code>cpu-ts-v1</code>). A modular HTTP hook (<code>FORENSIC_GPU_SERVICE_URL</code>) exists for optional external GPU inference.</p>
</details>

<details>
<summary><strong>Can it run on a normal laptop?</strong></summary>
<p>Yes. Unit tests, Vitest UI verification, PDF generation tests, and the offline benchmark CLI run locally on any Node.js 22+ or Bun 1.2+ laptop without GPU hardware. Adding free Supabase and Groq keys enables live persisted text and image scans.</p>
</details>

<details>
<summary><strong>What types of content can it analyze?</strong></summary>
<p>Text (200 to 20,000 characters) and Images (JPEG, PNG, WebP up to 10 MB and 40 MP) are implemented and working today. Video and Document tabs in <code>/analyze</code> currently check file constraints on the client only and explicitly indicate that detection is not yet connected.</p>
</details>

<details>
<summary><strong>Is AI detection always accurate?</strong></summary>
<p>No. No automated AI detector achieves zero false positives or zero false negatives across unseen generators, heavy recompression, or hybrid composites. Live Origin AI likelihood scores are explicitly labeled uncalibrated heuristics, and empirical detector benchmarking remains marked <code>PENDING_LABELED_DATASET</code> until validated on a large external dataset.</p>
</details>

<details>
<summary><strong>How are forensic results interpreted?</strong></summary>
<p>Reports separate directly measured properties (dimensions, hashes, entropy, 2D-FFT, SRM residual variance), interpretative visual signals, applicability status per image modality, 40 security checks, and explicitly <code>NOT MEASURED</code> instrumentation gaps (such as PRNU/HSM) so reviewers can weigh evidence cautiously.</p>
</details>

<details>
<summary><strong>Can I contribute without AI/ML expertise?</strong></summary>
<p>Yes. High-impact contributions exist in React/Tailwind UI accessibility, TypeScript validation, Vitest unit tests, PDF formatting, GitHub Actions CI setup, security hardening, and contributor documentation.</p>
</details>

<details>
<summary><strong>How do I report a bug?</strong></summary>
<p>Open a new issue using the <a href=".github/ISSUE_TEMPLATE/bug_report.yml">Bug Report template</a> with reproduction steps, environment details, and expected vs actual behavior. Report security issues privately via <a href="SECURITY.md">SECURITY.md</a>.</p>
</details>

<details>
<summary><strong>How do I propose a research experiment?</strong></summary>
<p>Use the <a href=".github/ISSUE_TEMPLATE/research_proposal.yml">Research Proposal template</a> detailing your forensic hypothesis, evaluation metrics, failure modes, and dataset licensing/provenance before running experiments via <code>scripts/run-forensic-benchmark.ts</code>.</p>
</details>

<details>
<summary><strong>What license governs the project?</strong></summary>
<p>Origin AI's source code and original documentation are licensed under the <a href="LICENSE">MIT License</a> (Copyright (c) 2026 MRINAL PRAKASH). Third-party fixtures, datasets, and external model dependencies follow the terms documented in <a href="docs/ASSET_ATTRIBUTION.md">docs/ASSET_ATTRIBUTION.md</a>.</p>
</details>

---

<div align="center">

**ORIGIN AI** · Maintained by [Mrinal Prakash](https://github.com/MRINALPRAKASHFSD) · [Contributing](CONTRIBUTING.md) · [Asset Attribution](docs/ASSET_ATTRIBUTION.md) · [MIT License](LICENSE)

_Evidence before verdicts._

</div>
