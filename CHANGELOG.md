# Changelog

All notable changes to Origin AI will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-10-12

### Added

- Complete AI text detection engine with streaming SSE response handling.
- Multi-dimensional assessment scoring: AI likelihood, confidence ratings, and reasoning breakdown.
- Passage-level highlighting with categorized color accents (high, moderate, low, human).
- Server-side quota management enforcing rate limits per IP hash and authenticated user ID.
- Private Supabase Storage bucket integration (`origin-assets`) with 7-day retention and automated cleanup worker.
- Anonymous guest token system utilizing SHA-256 hash authorization.
- Comprehensive Vitest test suite covering edge boundaries, stream timeouts, and persistence failures.
- GitHub Actions CI workflow verifying formatting, linting, type-checking, tests, and builds.
- CodeQL security analysis workflow and Dependabot integration.
- Comprehensive developer guidelines in .cursor/rules and AGENTS.md.

### Security

- Isolated all AI Gateway and database credentials strictly server-side.
- Zero client-side access to administrative Supabase roles.
- Input validation with strict MIME type and file magic number inspection.

## [0.2.0] - 2026-10-08

### Added

- Drizzle ORM schema and migrations for scans, scan claims, and asset storage.
- Server function integration via TanStack Start `createServerFn`.
- Radix UI component library implementation.

## [0.1.0] - 2026-10-03

### Added

- Project initialization with TanStack Start, React 19, TypeScript, and Tailwind CSS v4.
- Vite build configuration and Bun runtime integration.
