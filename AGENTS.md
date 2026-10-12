# Agent Development Guidelines

- Text analysis runs in an optional-auth server function that streams the AI Gateway Responses API and saves results to the `scans` table; keeps the key server-side.
- Brand name lives only in src/lib/brand.ts so it can be swapped later.
- Scans are read/written only through server functions using the admin client after ownership checks (account user_id or SHA-256 of a random browser guest token); guests never get direct table access.
- Guest/user quotas are enforced server-side by counting scans per ip_hash/user_id; limits live in src/lib/scans.server.ts.
