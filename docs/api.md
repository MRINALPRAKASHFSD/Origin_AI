# Server Functions API Reference

Origin AI uses TanStack Start server functions (`createServerFn`). These functions run exclusively in the Nitro server environment and provide type-safe RPC endpoints for the frontend.

## Overview of Endpoints

| Function               | Method | Auth Required | Description                                   |
| ---------------------- | ------ | ------------- | --------------------------------------------- |
| `analyzeText`          | POST   | Optional      | Stream AI text analysis and record scan       |
| `getScanById`          | GET    | Optional      | Retrieve an existing scan by UUID             |
| `listRecentScans`      | GET    | Optional      | Fetch recent scans owned by user or guest     |
| `uploadAsset`          | POST   | Optional      | Upload file to private storage with 7-day TTL |
| `cleanupExpiredAssets` | POST   | Admin Secret  | Scheduled job to remove expired assets        |

---

### `analyzeText`

Analyzes a raw text string for indicators of AI generation.

**Input Payload**:

```typescript
{
  text: string;           // Minimum 50 characters, maximum 25,000 characters
  guestToken?: string;    // Browser-generated random string for anonymous sessions
}
```

**Response Format**:

```typescript
{
  id: string; // Scan UUID
  ai_likelihood: number; // Integer 0-100
  confidence: "low" | "moderate" | "high";
  reasoning: string; // Executive summary of the assessment
  signals: Array<{
    name: string; // e.g., "Perplexity", "Repetition Patterns"
    direction: "human" | "ai" | "mixed";
    weight: number;
    explanation: string;
  }>;
  segments: Array<{
    text: string; // Segment text slice
    assessment: "ai" | "human" | "mixed";
    reasoning: string; // Segment-level rationale
  }>;
  created_at: string; // ISO timestamp
}
```

---

### `getScanById`

Fetches a previously completed scan report.

**Input Payload**:

```typescript
{
  id: string;             // Scan UUID
  guestToken?: string;    // Required if scan was performed as a guest
}
```

**Security Rules**:

- Returns `404 Not Found` or `403 Forbidden` if the scan does not exist or the requester does not own it.
- Never discloses database-level errors to the caller.

---

### `uploadAsset`

Uploads an attachment or document to private storage for analysis.

**Input Payload**:

```typescript
{
  fileName: string;
  fileSize: number;       // Max 10MB
  mimeType: string;       // Allowed: text/plain, application/pdf, text/markdown
  fileBuffer: string;     // Base64 encoded file payload
  guestToken?: string;
}
```

**Validation Checks**:

1. Checks file extension against allowlist.
2. Inspects file magic bytes to verify actual content matches claimed MIME type.
3. Enforces 10MB size ceiling.
4. Generates a 7-day expiration timestamp.

---

### `cleanupExpiredAssets`

Prunes assets older than 7 days from object storage and PostgreSQL.

**Authorization**:
Requires `Authorization: Bearer <CRON_SECRET>` header matching the server's `ASSET_CLEANUP_CRON_SECRET`.
