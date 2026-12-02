# Server Functions API Reference

Origin AI uses TanStack Start server functions (`createServerFn`) inside the Nitro server runtime. Browsers call these RPC endpoints without holding API keys or direct database credentials.

## Overview of Endpoints

| Function               | Method | Auth Required | Description                                                            |
| ---------------------- | ------ | ------------- | ---------------------------------------------------------------------- |
| `analyzeText`          | POST   | Optional      | Stream AI text analysis and record scan                                |
| `analyzeImage`         | POST   | Optional      | Validate, normalize, extract forensic metrics, and run vision analysis |
| `getScanById`          | GET    | Optional      | Retrieve an existing scan by UUID                                      |
| `listRecentScans`      | GET    | Optional      | Fetch recent scans owned by user or guest                              |
| `uploadAsset`          | POST   | Optional      | Upload file to private storage with 7-day TTL                          |
| `cleanupExpiredAssets` | POST   | Admin Secret  | Scheduled job to remove expired assets                                 |

---

### `analyzeText`

Analyzes a text submission for synthetic generation cues.

**Input Payload**:

```typescript
{
  text: string;        // 50 to 25,000 characters
  guestToken?: string; // Browser-generated UUID for anonymous sessions
}
```

---

### `analyzeImage`

Validates and normalizes an uploaded image (`FormData` binary upload or JSON base64 payload), stores the original bytes privately in `origin-assets`, computes deterministic structural/spectral/noise metrics, queries the multimodal gateway, and persists a structured report.

**Constraints**:

- Allowed formats: JPEG, PNG, WebP (`image/jpeg`, `image/png`, `image/webp`)
- Size ceiling: `10 MB` (`MAX_IMAGE_BYTES`)
- Decompression bound: `40 MP` and minimum `16x16` pixel dimensions
- Automatic quota rollback and storage cleanup when validation or upstream inference fails

---

### `getScanById`

Fetches a persisted scan report and verifies ownership against `user_id` or `guest_token_hash`.

**Input Payload**:

```typescript
{
  id: string;          // Scan UUID
  guestToken?: string; // Required for unauthenticated guest scans
}
```

**Security Rules**:

- Returns not-found or forbidden responses when the scan does not exist or ownership verification fails.
- Never discloses raw database error codes or upstream stack traces to callers.

---

### `uploadAsset`

Uploads a file attachment to private object storage after extension, magic-byte, and size checks with a 7-day expiration timestamp.

---

### `cleanupExpiredAssets`

Deletes expired `file_assets` rows and `origin-assets` storage objects older than 7 days. Requires `Authorization: Bearer <ASSET_CLEANUP_CRON_SECRET>`.
