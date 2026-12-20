# Deploying Leadscope on Render

Leadscope runs as a **single full-stack Node.js web service** (React + Vite frontend served directly by Express in `server.ts`) — so you do **not** need separate Next.js and Python servers on Render.

## Option 1: One-click Blueprint (Recommended)

1. Push this project to a GitHub repository.
2. Open [Render Dashboard](https://dashboard.render.com) → **New** → **Blueprint**.
3. Select your GitHub repository — Render automatically detects `render.yaml`.
4. Review the service settings and click **Apply**.
5. After creation, open **Environment** on the service and optionally add:
   - `OPEN_PAGERANK_KEY` — Your Keywords Everywhere Open PageRank API key.
   - `OPEN_PAGERANK_PROXY_URL` — Format: `http://USER:PASS@HOST:PORT` (only if your OPR key is IP-whitelisted).
   - `PAGESPEED_KEY` — Optional Google PageSpeed Insights API key for shareable reports.
   - `OVERPASS_ENDPOINT` — Optional self-hosted Overpass mirror URL.

`BYOK_ENCRYPTION_KEY` is generated automatically by Render so saved Webshare proxy credentials and DataForSEO keys remain readable across restarts.

## Option 2: Manual Web Service

If you create a **Web Service** manually in Render:

- **Runtime**: `Node` (Node 20+)
- **Build Command**: `npm install --include=dev && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Environment Variables**:
  - `NODE_ENV` = `production`
  - `BYOK_ENCRYPTION_KEY` = output of `openssl rand -base64 32`
  - (optional) `OPEN_PAGERANK_KEY`, `OPEN_PAGERANK_PROXY_URL`, `PAGESPEED_KEY`

> Note: Render automatically sets `PORT` at runtime, and `server.ts` binds to `0.0.0.0:$PORT`.

## Saving Leads & Webshare Proxies Across Redeploys

On Render's free tier, local disk files reset when a service restarts or redeploys. To persist saved leads, search history, and Webshare proxies permanently:

1. Use a paid Render plan (Starter or higher).
2. Add a **Persistent Disk** mounted at `/var/data` (1 GB is plenty).
3. Set environment variable `DATA_DIR=/var/data`.

(Alternatively, uncomment the `disk` and `DATA_DIR` lines inside `render.yaml`.)

## Adding Webshare Proxies

Once live on Render:
1. Open your deployed URL → **Proxies** tab in the sidebar.
2. Paste your Webshare proxies (`ip:port:username:password` or `http://user:pass@ip:port`, one per line).
3. Click **Add & auto-authenticate**. Healthy proxies are encrypted with AES-256-GCM and assigned 1-per-worker across the 10 parallel scraping workers.
