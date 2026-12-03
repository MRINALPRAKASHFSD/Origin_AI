# Deployment Guide

Origin AI builds with Nitro targeting Cloudflare Workers, Node.js servers, or Vercel.

## Prerequisites

- Node.js 22+ or Bun 1.2+
- A Supabase project with PostgreSQL and a private `origin-assets` storage bucket
- AI Gateway credentials (for example Groq or Cloudflare AI Gateway)

## Building the Production Artifact

Run the production build command:

```bash
npm run build
```

The build writes:

- `.output/public`: Client static assets (JavaScript, CSS, fonts, images)
- `.output/server`: Nitro edge server bundle and Wrangler configuration

## Deploying to Cloudflare Workers

1. Install Wrangler CLI:

   ```bash
   npm install -g wrangler
   ```

2. Configure runtime environment variables in the Cloudflare dashboard or `.dev.vars`:

   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   AI_GATEWAY_API_KEY=your-ai-gateway-key
   AI_GATEWAY_IMAGE_MODEL=qwen/qwen3.8-27b
   AI_GATEWAY_IMAGE_MAX_TOKENS=950
   AI_GATEWAY_IMAGE_REASONING_EFFORT=none
   ASSET_CLEANUP_CRON_SECRET=your-cron-secret
   ```

   If you deploy an external CUDA forensic inference service later, set `FORENSIC_GPU_SERVICE_URL`. When unset, 2D-FFT and SRM residual extraction execute on CPU without GPU hardware.

3. Deploy using Nitro:

   ```bash
   npx nitro deploy --prebuilt
   ```

## Scheduled Asset Cleanup Worker

Configure a daily cron trigger to invoke the cleanup endpoint:

```bash
curl -X POST https://your-domain.com/api/cleanup-assets \
  -H "Authorization: Bearer $ASSET_CLEANUP_CRON_SECRET"
```

This request prunes expired `file_assets` records older than 7 days and deletes their binaries from `origin-assets`.
