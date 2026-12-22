import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { store } from "./src/server/store";
import { createInitialWorkers, provider, run, seal, WORKER_COUNT } from "./src/server/jobs";
import { getMemorySnapshot } from "./src/server/memory-guard";
import { isValidDomain, normalizeDomain } from "./src/server/crawl-utils";
import { fetchOpenPageRank } from "./src/server/opr";
import {
  addAndAuthenticateProxies,
  listPublicProxies,
  rebalanceWorkers,
  testAllProxies,
  testProxyById,
} from "./src/server/proxy-manager";
import { regions, samples, type Lead } from "./src/model";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const COOKIE_NAME = "leadscope";

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getWorkspace(req: express.Request, res: express.Response) {
  const cookies = parseCookies(req.headers.cookie);
  const { workspace, created } = store.getOrCreateWorkspace(cookies[COOKIE_NAME]);
  if (created) {
    const isHttps =
      req.secure ||
      String(req.headers["x-forwarded-proto"] || "")
        .split(",")[0]
        .trim() === "https";
    const attrs = [
      `${COOKIE_NAME}=${encodeURIComponent(workspace.id)}`,
      "Path=/",
      "Max-Age=31536000",
      "HttpOnly",
      ...(isHttps
        ? ["SameSite=None", "Secure", "Partitioned"]
        : ["SameSite=Lax"]),
    ];
    res.setHeader("Set-Cookie", attrs.join("; "));
  }
  return workspace;
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(express.json({ limit: "3mb" }));

  app.get(["/health", "/api/health"], (_req, res) => {
    const mem = getMemorySnapshot();
    res.status(200).json({
      status: "ok",
      service: "leadscope",
      rssMb: mem.rssMb,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/favicon.ico", (_req, res) => {
    const candidates = [
      path.resolve(__dirname, "favicon.svg"),
      path.resolve(__dirname, "dist", "favicon.svg"),
      path.resolve(__dirname, "public", "favicon.svg"),
    ];
    const icon = candidates.find((p) => fs.existsSync(p));
    if (icon) {
      res.type("image/svg+xml").setHeader("Cache-Control", "public, max-age=86400").sendFile(icon);
      return;
    }
    res.status(204).end();
  });

  app.get("/api/workspace", (req, res) => {
    const w = getWorkspace(req, res);
    const list = store.listJobs(w.id).map(({ owner: _owner, ...rest }) => rest);
    const rows = store
      .listWorkspaceRows(w.id)
      .filter((x) => !w.blocked.includes(x.data.domain));
    res.json({
      saved: w.saved,
      blocked: w.blocked,
      balance: w.balance,
      jobs: list,
      rows,
      ready:
        Buffer.from(process.env.BYOK_ENCRYPTION_KEY || "", "base64").length === 32,
    });
  });

  app.get("/api/proxies", (_req, res) => {
    res.json({
      proxies: listPublicProxies(),
      workerCount: WORKER_COUNT,
    });
  });

  app.post("/api/proxies", async (req, res) => {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      res.status(400).json({ error: "JSON required" });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const fail = (message: string) => res.status(400).json({ error: message });

    if (b.action === "add") {
      const text = typeof b.text === "string" ? b.text : "";
      if (!text.trim()) {
        fail("Paste at least one proxy (ip:port:username:password or http://user:pass@ip:port).");
        return;
      }
      if (text.length > 50_000) {
        fail("Proxy list is too large.");
        return;
      }
      const result = await addAndAuthenticateProxies(text);
      res.json({
        ...result,
        proxies: listPublicProxies(),
        workerCount: WORKER_COUNT,
      });
      return;
    }

    if (b.action === "testAll") {
      const proxies = await testAllProxies();
      res.json({ proxies, workerCount: WORKER_COUNT });
      return;
    }

    if (b.action === "rebalance") {
      const proxies = rebalanceWorkers(WORKER_COUNT);
      res.json({ proxies, workerCount: WORKER_COUNT });
      return;
    }

    if (b.action === "clearFailed") {
      const removed = store.deleteFailedProxies();
      const proxies = rebalanceWorkers(WORKER_COUNT);
      res.json({ removed, proxies, workerCount: WORKER_COUNT });
      return;
    }

    const id = typeof b.id === "string" ? b.id : "";
    if (!/^[a-f0-9-]{36}$/.test(id)) {
      fail("Invalid proxy ID.");
      return;
    }

    if (b.action === "test") {
      const updated = await testProxyById(id);
      if (!updated) {
        fail("Proxy not found.");
        return;
      }
      const proxies = rebalanceWorkers(WORKER_COUNT);
      res.json({ updated, proxies, workerCount: WORKER_COUNT });
      return;
    }

    if (b.action === "toggle") {
      const existing = store.getProxy(id);
      if (!existing) {
        fail("Proxy not found.");
        return;
      }
      const nextEnabled = !existing.enabled;
      store.updateProxy(id, {
        enabled: nextEnabled,
        status: nextEnabled ? (existing.outboundIp ? "ready" : "needs_reauth") : "disabled",
        assignedWorker: nextEnabled ? existing.assignedWorker : null,
      });
      const proxies = rebalanceWorkers(WORKER_COUNT);
      res.json({ proxies, workerCount: WORKER_COUNT });
      return;
    }

    if (b.action === "delete") {
      store.deleteProxy(id);
      const proxies = rebalanceWorkers(WORKER_COUNT);
      res.json({ proxies, workerCount: WORKER_COUNT });
      return;
    }

    fail("Unsupported proxy action.");
  });

  app.get("/api/report/:id", (req, res) => {
    const id = req.params.id;
    if (!/^[a-f0-9-]{36}$/.test(id)) {
      res.status(404).json({ error: "Report not found." });
      return;
    }
    const report = store.getReport(id);
    if (!report) {
      res.status(404).json({ error: "Report not found or revoked." });
      return;
    }
    res.json({ id: report.id, created: report.created, data: report.data });
  });

  app.post("/api/workspace", async (req, res) => {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      res.status(400).json({ error: "JSON required" });
      return;
    }

    const b = (req.body ?? {}) as Record<string, unknown>;
    const w = getWorkspace(req, res);
    const fail = (message: string) => res.status(400).json({ error: message });

    if (b.action === "start") {
      const { query, target, region, threshold, paid, storeSize } = b;
      const validSizes = ["small-mid", "small", "all"];
      const resolvedStoreSize =
        typeof storeSize === "string" && validSizes.includes(storeSize)
          ? (storeSize as "small-mid" | "small" | "all")
          : "small-mid";
      if (
        typeof region !== "string" ||
        !regions.includes(region) ||
        typeof query !== "string" ||
        !/[\p{L}]/u.test(query) ||
        query.trim().length < 2 ||
        query.length > 80 ||
        typeof target !== "number" ||
        !Number.isInteger(target) ||
        target < 1 ||
        target > 100 ||
        typeof threshold !== "number" ||
        !Number.isInteger(threshold) ||
        threshold < 1 ||
        threshold > 100 ||
        typeof paid !== "boolean" ||
        (paid && !w.secret)
      ) {
        fail("Check your search settings.");
        return;
      }

      const active = store.findActiveJob(w.id);
      if (active && Date.now() - Date.parse(active.created) < 900000) {
        fail("A search is already running.");
        return;
      }

      const job = store.createJob({
        owner: w.id,
        query: query.trim(),
        region,
        target,
        threshold,
        paid,
        storeSize: resolvedStoreSize,
        status: "Discovering",
        progress: {
          audited: 0,
          discovered: 0,
          failed: 0,
          qualified: 0,
          cached: 0,
          scraped: 0,
          emailsFound: 0,
          phonesFound: 0,
          socialsFound: 0,
          pagesScanned: 0,
          startedAt: new Date().toISOString(),
          workerCount: WORKER_COUNT,
          workers: createInitialWorkers(),
          activity: [
            {
              ts: new Date().toISOString(),
              workerId: 0,
              domain: "start",
              kind: "info",
              message: `Scraping started for "${query.trim()}" in ${region} (${WORKER_COUNT} parallel workers)`,
            },
          ],
        },
      });

      setImmediate(() => {
        void run(job);
      });
      res.json({ id: job.id });
      return;
    }

    if (b.action === "hydrate") {
      const jobs = Array.isArray(b.jobs) ? b.jobs : [];
      const rows = Array.isArray(b.rows) ? b.rows : [];
      const saved = Array.isArray(b.saved) ? (b.saved as string[]) : undefined;
      const blocked = Array.isArray(b.blocked) ? (b.blocked as string[]) : undefined;
      const hydratedJobs = store.hydrateWorkspace(w.id, {
        jobs,
        rows,
        saved,
        blocked,
      });
      res.json({ ok: true, hydratedJobs });
      return;
    }

    if (b.action === "disconnect") {
      store.updateWorkspace(w.id, { secret: null, balance: null });
      res.json({ ok: true });
      return;
    }

    if (b.action === "test" || b.action === "connect") {
      try {
        const login = String(b.login || "").trim();
        const password = String(b.password || "").trim();
        if (!login || !password) {
          fail("Enter both credentials.");
          return;
        }
        const auth = Buffer.from(`${login}:${password}`).toString("base64");
        const result = await provider(auth);
        const balance = Number(result.money?.balance);
        if (!Number.isFinite(balance)) {
          fail("Unable to retrieve your account balance.");
          return;
        }
        if (b.action === "connect") {
          if (
            Buffer.from(process.env.BYOK_ENCRYPTION_KEY || "", "base64").length !== 32
          ) {
            fail("Configure BYOK_ENCRYPTION_KEY on the server before saving.");
            return;
          }
          store.updateWorkspace(w.id, {
            secret: seal(auth),
            balance: balance.toFixed(2),
          });
        }
        res.json({ balance: balance.toFixed(2) });
        return;
      } catch {
        fail("Connection failed. Check your API credentials and try again.");
        return;
      }
    }

    const domain = normalizeDomain(b.domain);
    if (!isValidDomain(domain)) {
      fail("Enter a valid domain.");
      return;
    }

    if (b.action === "save" || b.action === "block" || b.action === "restore") {
      const saved = w.saved.filter((x) => x !== domain);
      const blocked = w.blocked.filter((x) => x !== domain);
      if (b.action === "save" && !w.saved.includes(domain)) saved.push(domain);
      if (b.action === "block") {
        blocked.push(domain);
        store.deleteReportsForDomain(w.id, domain);
      }
      store.updateWorkspace(w.id, { saved, blocked });
      res.json({ ok: true });
      return;
    }

    if (b.action === "report" && !w.blocked.includes(domain)) {
      const l: Lead | undefined =
        b.job === "demo"
          ? samples.find((x) => x.domain === domain)
          : store
              .listWorkspaceRows(w.id)
              .find((x) => x.job === b.job && x.data.domain === domain)?.data;
      if (!l || l.score === null) {
        fail("Audit unavailable.");
        return;
      }

      const metrics: Record<string, number | null> = {
        "Mobile performance": null,
        "LCP (ms)": null,
        CLS: null,
        "INP (ms)": null,
        "Open PageRank": null,
      };

      if (b.job !== "demo") {
        await Promise.all(
          [
            async () => {
              const keyParam = process.env.PAGESPEED_KEY
                ? `&key=${encodeURIComponent(process.env.PAGESPEED_KEY)}`
                : "";
              const ps = (await (
                await fetch(
                  `https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&url=${encodeURIComponent(`https://${domain}`)}${keyParam}`,
                  { signal: AbortSignal.timeout(15000) },
                )
              ).json()) as {
                lighthouseResult?: {
                  categories?: { performance?: { score?: number | null } };
                  audits?: Record<string, { numericValue?: number }>;
                };
                loadingExperience?: {
                  metrics?: {
                    INTERACTION_TO_NEXT_PAINT?: { percentile?: number };
                  };
                };
              };
              const data = ps.lighthouseResult;
              if (data) {
                metrics["Mobile performance"] =
                  data.categories?.performance?.score == null
                    ? null
                    : Math.round(data.categories.performance.score * 100);
                metrics["LCP (ms)"] =
                  data.audits?.["largest-contentful-paint"]?.numericValue ?? null;
                metrics.CLS =
                  data.audits?.["cumulative-layout-shift"]?.numericValue ?? null;
                metrics["INP (ms)"] =
                  ps.loadingExperience?.metrics?.INTERACTION_TO_NEXT_PAINT
                    ?.percentile ?? null;
              }
            },
            async () => {
              const opr = await fetchOpenPageRank(domain);
              metrics["Open PageRank"] = opr.pageRank;
            },
          ].map((fn) => fn().catch(() => null)),
        );
      }

      const report = store.createReport(w.id, {
        ...l,
        phone: undefined,
        email: undefined,
        social: undefined,
        socialLinks: undefined,
        metrics,
      });
      res.json({ id: report.id });
      return;
    }

    fail("Unsupported action");
  });

  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  const renderNotFoundHtml = () => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>404 • Leadscope</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <style>
      body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#f8fafc;color:#111827;display:grid;place-items:center;min-height:100vh;padding:24px}
      main{max-width:420px;text-align:center;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:36px 28px}
      p.code{margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.08em;color:#fb6043;text-transform:uppercase}
      h1{margin:0 0 10px;font-size:24px}
      p{margin:0 0 22px;color:#4b5563;line-height:1.5;font-size:14px}
      a{display:inline-block;background:#111827;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:14px;font-weight:600}
    </style>
  </head>
  <body>
    <main>
      <p class="code">404</p>
      <h1>Page not found</h1>
      <p>The page you requested does not exist in Leadscope.</p>
      <a href="/">Return to Lead explorer</a>
    </main>
  </body>
</html>`;

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.get(["/", "/report/:id"], (req, res, next) => {
      if (req.path.startsWith("/report/")) {
        const id = req.params.id;
        const exists = /^[a-f0-9-]{36}$/.test(id) && Boolean(store.getReport(id));
        if (!exists) res.status(404);
      }
      next();
    });
    app.use((req, res, next) => {
      const p = req.path;
      const isKnown =
        p === "/" ||
        p.startsWith("/report/") ||
        p.startsWith("/src/") ||
        p.startsWith("/@") ||
        p.startsWith("/node_modules/") ||
        p.startsWith("/flags/") ||
        p === "/favicon.svg" ||
        /\.[a-z0-9]{1,8}$/i.test(p);
      if (!isKnown) {
        res.status(404).type("html").send(renderNotFoundHtml());
        return;
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    // Works both when run via tsx from repo root and via bundled dist/server.mjs
    const distPath = fs.existsSync(path.resolve(__dirname, "index.html"))
      ? __dirname
      : path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath, { index: false }));
      app.get("/", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
      app.get("/report/:id", (req, res) => {
        const id = req.params.id;
        const exists = /^[a-f0-9-]{36}$/.test(id) && Boolean(store.getReport(id));
        if (!exists) res.status(404);
        res.sendFile(path.join(distPath, "index.html"));
      });
      app.get("*", (_req, res) => {
        res.status(404).type("html").send(renderNotFoundHtml());
      });
    }
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Leadscope server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

void startServer();
