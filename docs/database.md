# Database Architecture & Migrations

Origin AI uses PostgreSQL hosted on Supabase, managed via Drizzle ORM schemas and versioned SQL migration files.

## Schema Models

### 1. `scans` Table

Stores complete analysis outcomes, score breakdowns, and ownership metadata.

| Column             | Type          | Constraints                           | Description                      |
| ------------------ | ------------- | ------------------------------------- | -------------------------------- |
| `id`               | `uuid`        | Primary Key, `gen_random_uuid()`      | Scan identifier                  |
| `user_id`          | `uuid`        | Nullable, references `auth.users(id)` | Authenticated owner              |
| `guest_token_hash` | `text`        | Nullable                              | SHA-256 hash of guest token      |
| `input_text`       | `text`        | Not Null                              | Source text analyzed             |
| `ai_likelihood`    | `integer`     | Not Null, Check (0 <= x <= 100)       | Likelihood percentage            |
| `confidence`       | `text`        | Not Null                              | "low", "moderate", "high"        |
| `reasoning`        | `text`        | Not Null                              | Assessment summary               |
| `signals`          | `jsonb`       | Not Null                              | Array of detected signal markers |
| `segments`         | `jsonb`       | Not Null                              | Highlighted passage breakdown    |
| `created_at`       | `timestamptz` | Not Null, Default `now()`             | Scan creation timestamp          |

### 2. `scan_quota_claims` Table

Tracks rate limits and abuse prevention without storing raw IP addresses.

| Column       | Type          | Constraints                      | Description               |
| ------------ | ------------- | -------------------------------- | ------------------------- |
| `id`         | `uuid`        | Primary Key, `gen_random_uuid()` | Claim identifier          |
| `ip_hash`    | `text`        | Not Null                         | SHA-256 hash of client IP |
| `user_id`    | `uuid`        | Nullable                         | Optional user ID          |
| `claimed_at` | `timestamptz` | Not Null, Default `now()`        | Timestamp of claim        |

### 3. `assets` Table

Manages uploaded documents and their retention windows.

| Column             | Type          | Constraints                      | Description                        |
| ------------------ | ------------- | -------------------------------- | ---------------------------------- |
| `id`               | `uuid`        | Primary Key, `gen_random_uuid()` | Asset identifier                   |
| `storage_path`     | `text`        | Not Null, Unique                 | Path in `origin-assets` bucket     |
| `user_id`          | `uuid`        | Nullable                         | Account owner                      |
| `guest_token_hash` | `text`        | Nullable                         | Guest token hash                   |
| `file_name`        | `text`        | Not Null                         | Original file name                 |
| `mime_type`        | `text`        | Not Null                         | Validated MIME type                |
| `size_bytes`       | `bigint`      | Not Null                         | File size                          |
| `expires_at`       | `timestamptz` | Not Null                         | Expiration date (`now() + 7 days`) |
| `created_at`       | `timestamptz` | Not Null, Default `now()`        | Upload date                        |

## Migrations History

Migrations are located in `drizzle/migrations/`:

- `0000_migration.sql`: Initial schema initialization
- `0001_migration.sql`: Index optimization and constraints
- `0002_scan_quota_claims.sql`: Abuse mitigation and quota tracking table
- `0003_file_infrastructure.sql`: Asset lifecycle tracking and storage integration

## Row-Level Security (RLS)

Direct client access to tables is disabled. All reads and writes occur via server functions using the Supabase Service Role client after server-side ownership verification.
