import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { store, type JobRecord } from "./store";
import { audit, discover, matches, type Candidate } from "./crawl";
import { countEmails, countPhones, countSocials, getRootDomain } from "./crawl-utils";
import {
  getProxyForWorker,
  recordProxyOutcome,
} from "./proxy-manager";
import { getConcurrencyLimit, waitForMemoryHeadroom } from "./memory-guard";
import { classifyLeadTier, type ActivityEvent, type Lead, type WorkerState } from "@/model";

export const WORKER_COUNT = 10;

function encryptionKey() {
  const k = Buffer.from(process.env.BYOK_ENCRYPTION_KEY || "", "base64");
  if (k.length !== 32) throw Error("Encryption key unavailable");
  return k;
}

export function seal(value: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  return Buffer.concat([
    iv,
    c.update(value),
    c.final(),
    c.getAuthTag(),
  ]).toString("base64");
}

function open(value: string) {
  const buf = Buffer.from(value, "base64");
  const d = createDecipheriv("aes-256-gcm", encryptionKey(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(-16));
  return Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]).toString();
}

export async function provider(auth: string, target?: string) {
  const response = await fetch(
    "https://api.dataforseo.com/v3/" +
      (target ? "backlinks/summary/live" : "appendix/user_data"),
    {
      signal: AbortSignal.timeout(20000),
      method: target ? "POST" : "GET",
      headers: {
        Authorization: "Basic " + auth,
        "Content-Type": "application/json",
      },
      body: target ? JSON.stringify([{ target }]) : undefined,
      cache: "no-store",
    },
  );
  const result = (await response.json())?.tasks?.[0]?.result?.[0];
  if (!result) throw Error("Provider unavailable");
  return result;
}

export function createInitialWorkers(): WorkerState[] {
  return Array.from({ length: WORKER_COUNT }, (_, idx) => {
    const id = idx + 1;
    const proxy = getProxyForWorker(id);
    return {
      id,
      status: "idle",
      proxyLabel: proxy ? proxy.label : "Direct",
      completed: 0,
      failed: 0,
      pagesScanned: 0,
    };
  });
}

export async function run(j: JobRecord) {
  const workers: WorkerState[] =
    j.progress.workers && j.progress.workers.length === WORKER_COUNT
      ? j.progress.workers.map((w) => ({ ...w }))
      : createInitialWorkers();

  const activity: ActivityEvent[] = Array.isArray(j.progress.activity)
    ? [...j.progress.activity]
    : [];

  const p = {
    ...j.progress,
    emailsFound: j.progress.emailsFound ?? 0,
    phonesFound: j.progress.phonesFound ?? 0,
    socialsFound: j.progress.socialsFound ?? 0,
    pagesScanned: j.progress.pagesScanned ?? 0,
    startedAt: j.progress.startedAt ?? new Date().toISOString(),
    workerCount: WORKER_COUNT,
    workers,
    activity,
  };

  let lastFlush = 0;
  const flush = (status = "Auditing", force = false) => {
    const now = Date.now();
    if (!force && now - lastFlush < 250) return;
    lastFlush = now;
    p.workers = workers.map((w) => ({ ...w }));
    p.activity = activity.slice(0, 24);
    store.updateJob(j.id, { progress: p, status });
  };

  const pushActivity = (
    workerId: number,
    domain: string,
    kind: ActivityEvent["kind"],
    message: string,
  ) => {
    activity.unshift({
      ts: new Date().toISOString(),
      workerId,
      domain,
      kind,
      message,
    });
    if (activity.length > 24) activity.length = 24;
  };

  const settings = () => store.getWorkspace(j.owner);

  try {
    pushActivity(0, "discovery", "info", `Searching "${j.query}" in ${j.region} with ${WORKER_COUNT} parallel workers…`);
    flush("Discovering", true);

    const initialSettings = settings();
    const { candidates, fallback, source } = await discover(
      j.query,
      j.region,
      j.target * 4,
      initialSettings?.blocked ?? [],
      { storeSize: j.storeSize || "small-mid" },
    );

    p.source = source;
    if (fallback) {
      p.note =
        "Live Common Crawl index returned limited matches. Results include verified stores from the Common Crawl e-commerce catalog.";
    }
    p.discovered = candidates.length;

    if (!candidates.length) {
      p.note =
        "No matching e-commerce stores found. Try a broader niche keyword or another region.";
      p.finishedAt = new Date().toISOString();
      pushActivity(0, "discovery", "error", "No matching e-commerce stores found.");
      flush("Completed", true);
      return;
    }

    const concurrency = getConcurrencyLimit(WORKER_COUNT);
    const activeWorkersCount = Math.min(concurrency, candidates.length);
    const siteWord = candidates.length === 1 ? "website" : "websites";
    const workerWord = activeWorkersCount === 1 ? "worker" : "workers";
    pushActivity(
      0,
      "discovery",
      "success",
      `Found ${candidates.length} ${siteWord}, starting ${activeWorkersCount} parallel ${workerWord} (${source})`,
    );
    flush("Auditing", true);

    let nextIndex = 0;
    const queue: Candidate[] = [...candidates];
    const seenRoots = new Set<string>();

    const runWorker = async (workerIdx: number) => {
      const worker = workers[workerIdx];
      while (true) {
        if (p.qualified >= j.target) break;
        const idx = nextIndex++;
        if (idx >= queue.length) break;
        const b = queue[idx];
        const root = getRootDomain(b.domain);
        if (seenRoots.has(root)) {
          continue;
        }
        seenRoots.add(root);
        await waitForMemoryHeadroom();

        const excludedProxies = new Set<string>();
        let proxy = getProxyForWorker(worker.id, excludedProxies);
        worker.status = "working";
        worker.domain = b.domain;
        worker.proxyLabel = proxy ? proxy.label : "Direct";
        worker.stage = "Starting audit";
        flush("Auditing");

        const rawCached = store.findRecentAudit(b.domain, b.country);
        const cached =
          rawCached?.data.proxyUsed && Array.isArray(rawCached.data.findings)
            ? rawCached
            : null;
        let data: Lead | null = null;
        let auditId: string | null = cached?.id ?? null;

        if (cached) {
          p.cached++;
          data = cached.data;
          worker.stage = "Loaded from cache";
        } else {
          // Retry once with a longer timeout on transient errors (and failover proxy if present)
          let lastError: unknown;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              data = await audit(b, j.query, {
                proxy,
                timeoutMs: attempt === 0 ? 12000 : 18000,
                onStage: (stage) => {
                  worker.stage = stage;
                  flush("Auditing");
                },
              });
              if (proxy) recordProxyOutcome(proxy.id, true);
              break;
            } catch (err) {
              lastError = err;
              const msg = err instanceof Error ? err.message : "Request failed";
              const isTransient =
                /timeout|timed out|429|502|503|504|407|ECONN|ENOTFOUND|socket|Proxy/i.test(msg);
              if (proxy) {
                recordProxyOutcome(proxy.id, false, msg);
                if (isTransient && attempt === 0) {
                  excludedProxies.add(proxy.id);
                  proxy = getProxyForWorker(worker.id, excludedProxies);
                  worker.proxyLabel = proxy ? proxy.label : "Direct";
                  worker.stage = proxy
                    ? `Failover → ${proxy.label}`
                    : "Retrying direct (18s)";
                  pushActivity(
                    worker.id,
                    b.domain,
                    "info",
                    `Retry via ${worker.proxyLabel}: ${msg}`,
                  );
                  flush("Auditing");
                  continue;
                }
              } else if (isTransient && attempt === 0 && !/after retry/i.test(msg)) {
                worker.stage = "Retrying (18s timeout)";
                pushActivity(
                  worker.id,
                  b.domain,
                  "info",
                  `Retrying ${b.domain} with longer timeout (${msg})`,
                );
                flush("Auditing");
                continue;
              }
              break;
            }
          }

          if (data) {
            p.scraped++;
            const row = store.createAudit(b.domain, b.country, data);
            auditId = row.id;
          } else {
            p.failed++;
            worker.failed++;
            const rawMsg = lastError instanceof Error ? lastError.message : "";
            const msg =
              /^(Homepage|Robots|Blocked by robots|Bot challenge|Non-HTML|Insufficient|Page exceeds|Unsupported|Proxy|Timed out)/.test(
                rawMsg,
              )
                ? rawMsg
                : rawMsg
                  ? `Connection failed: ${rawMsg.slice(0, 60)}`
                  : "Connection failed or timed out";
            store.addResult(j.id, null, {
              ...b,
              website: `https://${b.host}`,
              niche: j.query,
              platform: "N/A",
              issues: [msg],
              failureReason: msg,
              score: null,
              status: "unknown",
              critical: 0,
              proxyUsed: proxy ? proxy.label : "Direct",
            });
            pushActivity(worker.id, b.domain, "error", `${b.domain}: ${msg}`);
            worker.status = "error";
            worker.stage = msg;
            flush("Auditing", true);
            continue;
          }
        }

        p.audited++;
        const config = settings();
        if (config?.blocked.includes(b.domain) || config?.blocked.includes(root)) {
          p.failed++;
          worker.failed++;
          flush("Auditing");
          continue;
        }

        const isStorefront = Boolean(data.checks?.includes("Storefront"));
        const isRegionOk = Boolean(data.checks?.includes("Region verified"));
        const isRelevant = matches(j.query, data, b.tags);

        const status = classifyLeadTier(
          data,
          j.threshold,
          isStorefront,
          isRegionOk,
          isRelevant,
        );

        data = {
          ...data,
          rootDomain: root,
          status,
          niche: j.query,
          proof: undefined,
        };

        const emailCount = countEmails(data.email);
        const phoneCount = countPhones(data.phone);
        const socialCount = countSocials(data);
        const pageCount = data.pages?.length || 0;

        if (emailCount > 0) p.emailsFound++;
        if (phoneCount > 0) p.phonesFound++;
        if (socialCount > 0) p.socialsFound++;
        p.pagesScanned += pageCount;

        if (status === "qualified" && p.qualified < j.target) {
          p.qualified++;
          if (j.paid && config?.secret) {
            try {
              const m = await provider(open(config.secret), b.domain);
              data.metrics = {
                Backlinks: m.backlinks,
                "Referring domains": m.referring_domains,
                "Domain rank": m.rank,
                "Spam score": m.backlinks_spam_score ?? null,
              };
            } catch {
              p.note = "Some DataForSEO metrics could not be retrieved.";
            }
          }
        }

        store.addResult(j.id, auditId, data);
        worker.completed++;
        worker.pagesScanned += pageCount;
        worker.status = "done";
        worker.stage = `${pageCount} ${pageCount === 1 ? "page" : "pages"}, ${emailCount} ${emailCount === 1 ? "email" : "emails"}`;
        pushActivity(
          worker.id,
          b.domain,
          "success",
          `${b.domain}: Score ${data.score ?? "N/A"} | ${pageCount}p | ${emailCount} email | ${phoneCount} phone | ${socialCount} social`,
        );
        flush("Auditing", true);
      }

      if (worker.status === "working") {
        worker.status = "idle";
        worker.stage = "Standby";
      }
      worker.domain = undefined;
    };

    const activeWorkers = Math.min(concurrency, queue.length);
    await Promise.all(
      Array.from({ length: activeWorkers }, (_, idx) => runWorker(idx)),
    );

    for (const w of workers) {
      if (w.status === "idle") {
        w.status = "done";
        w.stage = "Standby";
      }
    }

    p.finishedAt = new Date().toISOString();
    pushActivity(
      0,
      "done",
      "success",
      `Completed: ${p.audited} audited, ${p.emailsFound} with email, ${p.socialsFound} with socials`,
    );
    flush("Completed", true);
  } catch (e) {
    console.error(`[job ${j.id}] search failed:`, e);
    p.note =
      e instanceof Error && e.message.startsWith("Common Crawl")
        ? e.message
        : "The search was interrupted. Please try again.";
    p.finishedAt = new Date().toISOString();
    pushActivity(0, "error", "error", p.note);
    flush("Failed", true);
  }
}
