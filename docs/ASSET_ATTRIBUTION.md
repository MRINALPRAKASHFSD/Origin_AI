# Asset & Dependency Attribution Policy

Origin AI source code is released under the [MIT License](../LICENSE). That code license does **not** automatically extend to third-party datasets, external images, organization trademarks, or remote AI model weights.

This document records the ownership, usage scope, and licensing status of visual assets, documentation graphics, and test fixtures in the repository.

---

## 1. Source Code & Documentation

| Asset Type                        | Location                                                  | License                                 | Copyright / Ownership              |
| --------------------------------- | --------------------------------------------------------- | --------------------------------------- | ---------------------------------- |
| Application & library source code | `src/`, `scripts/`, `drizzle/`                            | MIT License                             | Copyright (c) 2026 MRINAL PRAKASH  |
| Documentation & guides            | `README.md`, `docs/*.md`, `CONTRIBUTING.md`               | MIT License                             | Copyright (c) 2026 MRINAL PRAKASH  |
| Contributor infrastructure        | `.github/` templates, `CODE_OF_CONDUCT.md`, `SECURITY.md` | MIT License / Contributor Covenant v2.x | Maintainer & open-source community |

---

## 2. Original Project Graphics & UI Screenshots

| Asset                            | Path                                                                               | Origin & Creation Method                                                                       | License     |
| -------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------- |
| Official Origin AI Logo Lockup   | [`public/brand/origin-ai-logo.png`](../public/brand/origin-ai-logo.png)            | Official project owner brand lockup (`Origin AI`, 2172x724)                                    | MIT License |
| Origin AI Dark & Light Lockups   | `public/brand/origin-ai-logo-dark.png`, `public/brand/origin-ai-logo-light.png`    | Alpha-isolated lockup derivatives for dark and light surfaces                                  | MIT License |
| Origin AI Icons & Favicons       | `public/brand/origin-ai-icon.png`, `public/favicon.ico`, `public/brand/*-chrome-*` | Cropped geometric Origin AI mark variants and app manifest icons                               | MIT License |
| Social Preview Banner (OG Image) | [`public/brand/og-image.png`](../public/brand/og-image.png)                        | 1200x630 Open Graph / Twitter preview banner derived from official lockup                      | MIT License |
| Legacy Grid Banner SVG           | [`docs/assets/origin-ai-logo.svg`](assets/origin-ai-logo.svg)                      | Initial vector diagram banner retained in archive                                              | MIT License |
| Landing Page Screenshot          | [`docs/assets/home-landing.png`](assets/home-landing.png)                          | Original screenshot captured from the live local Origin AI application (`/`)                   | MIT License |
| Image Workspace Screenshot       | [`docs/assets/image-analyze.png`](assets/image-analyze.png)                        | Original screenshot captured from the live local Origin AI application (`/analyze?mode=image`) | MIT License |
| Image Forensic Report Screenshot | [`docs/assets/image-scan-report.png`](assets/image-scan-report.png)                | Original screenshot captured from a live local Origin AI scan report (`/scans/$id`)            | MIT License |
| Evaluation Dashboard Screenshot  | [`docs/assets/evaluation-dashboard.png`](assets/evaluation-dashboard.png)          | Original screenshot captured from the internal `/evaluation` benchmark route                   | MIT License |

> Embedded third-party organization trademarks or UI mockups from external products are intentionally excluded from `docs/assets/`.

---

## 3. Repository Test Image Fixtures (`test/fixtures/images/`)

The files under `test/fixtures/images/` are internal test fixtures tracked in [`test/fixtures/benchmark-manifest.json`](../test/fixtures/benchmark-manifest.json) strictly for deterministic unit tests, upload validation boundaries, SHA-256 verification, and pipeline smoke benchmarks:

| Fixture                                         | SHA-256 Prefix | Role in Suite                                                      | Provenance & Redistribution Note                                                                                                                                                                                                             |
| ----------------------------------------------- | -------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/fixtures/images/ai/event_poster.png`      | `16528276204c` | Synthetic composite poster test (`ai` / `mixed_media`)             | Internal repository test fixture. Not certified for external commercial model training.                                                                                                                                                      |
| `test/fixtures/images/human/real_portrait.jpg`  | `bbec2ec6eac5` | Stripped-EXIF portrait test (`human` / `photograph`)               | Internal repository test fixture. Downstream redistributors should supply independently licensed photography datasets (e.g., CC0 / Unsplash / Creative Commons datasets with verified attribution) before redistributing evaluation corpora. |
| `test/fixtures/images/edited/leetcode_cert.png` | `74c5bba3e6d5` | Digital certificate composite (`edited` / `vector_graphic`)        | Internal repository test fixture containing an algorithmic coding platform certificate layout. Platform trademarks belong to their respective owners and are not covered by Origin AI's MIT license.                                         |
| `test/fixtures/images/human/camera_photo.png`   | `7ee70fbd894f` | Intentionally malformed 2,009-byte binary test payload (`unknown`) | Repository failure-boundary payload used to test fail-closed image decoder rejection.                                                                                                                                                        |

---

## 4. External Models & Runtime Services

Origin AI invokes configurable server-side AI Gateways (`AI_GATEWAY_URL`, `AI_GATEWAY_IMAGE_URL`) and supports optional remote inference endpoints (`FORENSIC_GPU_SERVICE_URL`).

- **No Model Weights Bundled**: Origin AI does not redistribute pre-trained neural network weights in this repository.
- **Provider Terms Apply**: Any upstream text or vision model invoked through an external API (for example Groq-hosted models `openai/gpt-oss-20b` or `qwen/qwen3.8-27b`) remains governed by its respective model license and API provider terms of service.
- **Benchmark Datasets**: Contributors proposing new benchmark manifests under `test/fixtures/` or external evaluation scripts must include explicit `source`, `provenance`, and `license` fields in accordance with `BenchmarkDatasetSampleSchema` (`src/lib/benchmark-dataset.ts`).
