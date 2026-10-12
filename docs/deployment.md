# Deployment Guide

Origin AI builds with Nitro targeting modern edge and serverless platforms, specifically Cloudflare Workers, Node.js servers, or Vercel.

## Prerequisites

- Node.js 22+ or Bun 1.2+
- A Supabase project with PostgreSQL and private object storage bucket `origin-assets`
- AI Gateway access credentials

## Building the Production Artifact

Run the production build command:

```bash
npm run build
```

The build produces:

- `.output/public`: Client static assets (JavaScript, CSS, fonts, images)
- `.output/server`: Nitro edge server bundle and Wrangler configuration

## Deploying to Cloudflare Workers

1. Install Wrangler CLI:

   ```bash
   npm install -g wrangler
   ```

2. Configure environment variables in Cloudflare dashboard or `.dev.vars`:

   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   AI_GATEWAY_API_KEY=your-ai-gateway-key
   ASSET_CLEANUP_CRON_SECRET=your-cron-secret
   ```

3. Deploy using Nitro:
   ```bash
   npx nitro deploy --prebuilt
   ```

## Scheduled Asset Cleanup Worker

Configure a daily cron trigger to call the cleanup endpoint:

```bash
curl -X POST https://your-domain.com/api/cleanup-assets \
  -H "Authorization: Bearer $ASSET_CLEANUP_CRON_SECRET"
```

This request deletes asset records older than 7 days from PostgreSQL and removes the underlying files from the `origin-assets` storage bucket.
