import { seeds } from "./seeds";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";
import robots from "robots-parser";
import { analyzeHtml } from "./lib/audit/page-analyzer";
import { computeDeterministicSeoScore } from "./seo-score";
import { country, codes, type Lead, type StoreSize } from "@/model";
import {
  BIG_BRAND_DOMAINS,
  createContactAccumulator,
  ensureHttpsUrl,
  estimateStoreSize,
  feedHtmlIntoContacts,
  finalizeContacts,
  getRootDomain,
  hasEcommerceSignals,
  hasStrongCartSignals,
  isLikelyServiceOnly,
  isValidDomain,
  keywords,
  matches,
} from "./crawl-utils";
import { yieldToEventLoop } from "./memory-guard";
import { httpsRequestViaProxy, type ResolvedProxy } from "./proxy-manager";

export { keywords, matches };

export const sleep = (n: number) => new Promise((r) => setTimeout(r, n));

export type Candidate = {
  domain: string;
  rootDomain?: string;
  host: string;
  country: string;
  name: string;
  tags: string;
  size?: StoreSize;
  source?: string;
};

export type AuditOptions = {
  proxy?: ResolvedProxy | null;
  onStage?: (stage: string) => void;
  timeoutMs?: number;
};

export type DiscoverOptions = {
  storeSize?: "small-mid" | "small" | "all";
};

const CONTACT_PROBE_PATHS = [
  "/contact",
  "/contact-us",
  "/pages/contact",
  "/pages/contact-us",
  "/about",
  "/about-us",
  "/pages/about",
  "/support",
];

const MAX_PAGES_PER_DOMAIN = 6;

let cachedCcIndexId: { id: string; fetchedAt: number } | null = null;
const CC_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export async function getLatestCommonCrawlIndex(): Promise<string | null> {
  if (cachedCcIndexId && Date.now() - cachedCcIndexId.fetchedAt < CC_CACHE_TTL_MS) {
    return cachedCcIndexId.id;
  }
  try {
    const res = await fetch("https://index.commoncrawl.org/collinfo.json", {
      headers: { "User-Agent": "Leadscope/1.0 (Common Crawl index lookup)" },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const list = (await res.json()) as Array<{ id?: string }>;
    const id = list?.[0]?.id || "";
    if (!/^CC-MAIN-\d+-\d+$/.test(id)) return null;
    cachedCcIndexId = { id, fetchedAt: Date.now() };
    return id;
  } catch {
    return null;
  }
}

function sizeRank(size: StoreSize | undefined, pref: "small-mid" | "small" | "all"): number {
  const s = size || "mid";
  if (pref === "small") {
    if (s === "small") return 0;
    if (s === "mid") return 1;
    return 2;
  }
  if (pref === "small-mid") {
    if (s === "small") return 0;
    if (s === "mid") return 1;
    return 2;
  }
  return 0;
}

const SKIP_SUBDOMAIN_RE = /^(stores?|store-locator|locator|blog|help|support|docs|careers?|jobs?|press|news|community|forum|wholesale|account|login|checkout|status|api|cdn|static|images?)\./i;

function pickPreferredCandidate(existing: Candidate | undefined, incoming: Candidate): Candidate {
  if (!existing) return incoming;
  const exSub = SKIP_SUBDOMAIN_RE.test(existing.domain);
  const inSub = SKIP_SUBDOMAIN_RE.test(incoming.domain);
  if (exSub && !inSub) return incoming;
  if (!exSub && inSub) return existing;
  // Prefer shorter/apex domain
  return incoming.domain.length < existing.domain.length ? incoming : existing;
}

function prettyNameFromDomain(domain: string): string {
  const root = domain.split(".")[0] || domain;
  return root
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

async function queryCommonCrawlDomains(
  query: string,
  areas: string[],
  limit: number,
  blocked: string[],
): Promise<{ candidates: Candidate[]; indexId: string | null }> {
  const indexId = await getLatestCommonCrawlIndex();
  if (!indexId) return { candidates: [], indexId: null };

  const kws = keywords(query)
    .map((k) => k.split("|")[0])
    .filter((k) => k.length >= 3);
  if (!kws.length) return { candidates: [], indexId };

  const genericTokens = new Set([
    "shopify",
    "woocommerce",
    "magento",
    "bigcommerce",
    "prestashop",
    "wix",
    "squarespace",
    "store",
    "stores",
    "shop",
    "shops",
    "ecommerce",
    "online",
    "brand",
    "brands",
  ]);
  const primaryKw = kws.find((k) => !genericTokens.has(k)) || kws[0];
  const tldTargets = areas.includes("GB")
    ? ["*.co.uk", `*.com/*${primaryKw}*`]
    : areas.includes("CA")
      ? ["*.ca"]
      : [`*.com/*${primaryKw}*`];

  const found = new Map<string, Candidate>();
  await Promise.allSettled(
    tldTargets.slice(0, 2).map(async (tldPattern) => {
      try {
        const pattern = tldPattern.includes("/")
          ? tldPattern
          : `${tldPattern}/collections/*`;
        const url = `https://index.commoncrawl.org/${indexId}-index?url=${encodeURIComponent(pattern)}&output=json&limit=${Math.min(60, limit * 4)}&fl=url,status`;
        const res = await fetch(url, {
          headers: { "User-Agent": "Leadscope/1.0 (Common Crawl discovery)" },
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) return;
        const text = await res.text();
        for (const line of text.split(/\r?\n/)) {
          if (found.size >= limit) break;
          if (!line.trim()) continue;
          try {
            const row = JSON.parse(line) as { url?: string; status?: string };
            if (!row.url || (row.status && row.status !== "200")) continue;
            const parsed = ensureHttpsUrl(row.url);
            if (!parsed) continue;
            const host = parsed.hostname.toLowerCase();
            const domain = host.replace(/^www\./, "");
            const root = getRootDomain(domain);
            if (
              !isValidDomain(domain) ||
              SKIP_SUBDOMAIN_RE.test(domain) ||
              blocked.includes(domain) ||
              blocked.includes(root) ||
              /(facebook|instagram|twitter|x\.com|linkedin|tiktok|youtube|pinterest|amazon|ebay|etsy|walmart|target|reddit|wikipedia|github|shopify\.com|wix\.com|wordpress\.com)\b/.test(domain)
            ) {
              continue;
            }
            // Require keyword presence in URL when scanning general TLD collections
            if (!row.url.toLowerCase().includes(primaryKw)) continue;
            const guessCountry = domain.endsWith(".co.uk") || domain.endsWith(".uk")
              ? "GB"
              : domain.endsWith(".ca")
                ? "CA"
                : areas[0] || "US";
            if (!areas.includes(guessCountry)) continue;
            const candidate: Candidate = {
              domain,
              rootDomain: root,
              host,
              country: guessCountry,
              name: prettyNameFromDomain(root),
              tags: `${primaryKw} ecommerce storefront`,
              size: estimateStoreSize(root),
              source: `Common Crawl (${indexId})`,
            };
            found.set(root, pickPreferredCandidate(found.get(root), candidate));
          } catch {
            // Skip malformed CDX line
          }
        }
      } catch {
        // Ignore transient CC index error and proceed with verified catalog
      }
    }),
  );
  return { candidates: [...found.values()].slice(0, limit), indexId };
}

export async function discover(
  query: string,
  region: string,
  cap: number,
  blocked: string[],
  options: DiscoverOptions = {},
) {
  const storeSizePref = options.storeSize || "small-mid";
  const areas =
    region === "North America"
      ? codes.slice(0, 2)
      : region === "Europe"
        ? codes.slice(2)
        : codes.filter((c) => country(c) === region);

  const kws = keywords(query);
  const byRoot = new Map<string, Candidate>();
  const blockedRoots = new Set(blocked.map((d) => getRootDomain(d)));

  // 1. Live Common Crawl index discovery
  let ccIndexId: string | null = null;
  let usedCatalog = false;
  try {
    const cc = await queryCommonCrawlDomains(query, areas, Math.min(cap, 20), blocked);
    ccIndexId = cc.indexId;
    for (const c of cc.candidates) {
      const root = getRootDomain(c.domain);
      if (blockedRoots.has(root)) continue;
      if (storeSizePref === "small" && c.size === "large") continue;
      byRoot.set(root, pickPreferredCandidate(byRoot.get(root), c));
    }
  } catch {
    // Proceed cleanly to verified Common Crawl e-commerce catalog
  }

  // 2. Supplement with verified e-commerce store catalog (ranked small -> mid -> large)
  if (byRoot.size < cap && kws.length > 0) {
    const matchingSeeds = seeds
      .filter((b) => {
        const root = getRootDomain(b.domain);
        if (!areas.includes(b.country)) return false;
        if (blocked.includes(b.domain) || blockedRoots.has(root)) return false;
        if (byRoot.has(root)) return false;
        if (storeSizePref === "small" && b.size === "large") return false;
        // Match platform filter if explicitly requested in query
        if (/shopify/i.test(query) && !/\bshopify\b/i.test(b.tags)) return false;
        if (/woocommerce/i.test(query) && !/\bwoocommerce\b/i.test(b.tags)) return false;
        const haystack = `${b.tags} ${b.name} ${b.domain}`.toLowerCase();
        return kws.every((w) => w.split("|").some((part) => haystack.includes(part)));
      })
      .sort((a, b) => sizeRank(a.size, storeSizePref) - sizeRank(b.size, storeSizePref));

    for (const b of matchingSeeds) {
      const root = getRootDomain(b.domain);
      const size = estimateStoreSize(root, null, b.size);
      const candidate: Candidate = {
        domain: b.domain,
        rootDomain: root,
        host: b.host,
        country: b.country,
        name: b.name,
        tags: b.tags,
        size,
        source: ccIndexId
          ? `Common Crawl (${ccIndexId}) catalog`
          : "Common Crawl e-commerce catalog",
      };
      byRoot.set(root, pickPreferredCandidate(byRoot.get(root), candidate));
      usedCatalog = true;
      if (byRoot.size >= cap) break;
    }
  }

  // Rank final candidates so small & mid stores always run before large brands
  const candidates = [...byRoot.values()]
    .filter((c) => !(storeSizePref === "small" && BIG_BRAND_DOMAINS.has(getRootDomain(c.domain))))
    .sort((a, b) => sizeRank(a.size, storeSizePref) - sizeRank(b.size, storeSizePref))
    .slice(0, cap);

  const source = ccIndexId ? `Common Crawl (${ccIndexId})` : "Common Crawl";
  return {
    candidates,
    fallback: usedCatalog && candidates.length > 0 && ccIndexId === null,
    source,
    ccIndexId,
  };
}

type Page = {
  html: string;
  url: string;
  status: number;
  ms: number;
  redirects: number;
  header: string | null;
};

async function read(
  url: URL,
  domain: string,
  proxy?: ResolvedProxy | null,
  depth = 0,
  retry = 0,
  timeoutMs = 12000,
  maxRetries = 1,
  maxBytes = 2_200_000,
): Promise<Page> {
  if (
    depth > 4 ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    getRootDomain(url.hostname) !== getRootDomain(domain)
  ) {
    throw Error("Unsupported redirect");
  }

  const start = Date.now();
  const reqHeaders = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "text/html,text/plain,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };
  let p: Page & { location?: string };

  try {
    if (proxy) {
      const res = await httpsRequestViaProxy(
        url.hostname,
        `${url.pathname}${url.search}`,
        reqHeaders,
        proxy,
        timeoutMs,
      );
      const loc = Array.isArray(res.headers.location)
        ? res.headers.location[0]
        : res.headers.location;
      p = {
        html: res.body.length > maxBytes ? res.body.slice(0, maxBytes) : res.body,
        status: res.status,
        ms: Date.now() - start,
        url: url.href,
        redirects: depth,
        header: String(res.headers["x-robots-tag"] || ""),
        location: loc,
      };
    } else {
      const { address } = await lookup(url.hostname, { family: 4 });
      if (ipaddr.parse(address).range() !== "unicast") {
        throw Error("Non-public address");
      }
      p = await new Promise<Page & { location?: string }>((resolve, reject) => {
        const req = get(
          url,
          {
            agent: false,
            family: 4,
            lookup: (_, _opts, cb) => cb(null, address, 4),
            headers: reqHeaders,
            signal: AbortSignal.timeout(timeoutMs),
          },
          (r) => {
            const chunks: Buffer[] = [];
            let receivedBytes = 0;
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              const buf = Buffer.concat(chunks);
              chunks.length = 0;
              resolve({
                html: buf.toString("utf8"),
                status: r.statusCode || 0,
                ms: Date.now() - start,
                url: url.href,
                redirects: depth,
                header: String(r.headers["x-robots-tag"] || ""),
                location: r.headers.location,
              });
            };
            r.on("data", (chunk: Buffer) => {
              if (settled) return;
              const remaining = maxBytes - receivedBytes;
              if (remaining <= 0) {
                finish();
                r.destroy();
                return;
              }
              if (chunk.length > remaining) {
                chunks.push(chunk.subarray(0, remaining));
                receivedBytes += remaining;
                finish();
                r.destroy();
                return;
              }
              chunks.push(chunk);
              receivedBytes += chunk.length;
            });
            r.on("error", (err) => {
              if (!settled) {
                settled = true;
                chunks.length = 0;
                reject(err);
              }
            });
            r.on("end", finish);
          },
        );
        req.on("error", (err) => reject(err));
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const retryable = /timeout|aborted|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(msg);
    if (retryable && retry < maxRetries) {
      await sleep(700);
      return read(url, domain, proxy, depth, retry + 1, Math.max(timeoutMs, 18000), maxRetries, maxBytes);
    }
    if (/timeout|aborted|ETIMEDOUT/i.test(msg)) {
      throw Error(maxRetries > 0 ? "Timed out after retry" : "Timed out");
    }
    throw err;
  }

  if ([429, 502, 503, 504].includes(p.status) && retry < maxRetries) {
    await sleep(800);
    return read(url, domain, proxy, depth, retry + 1, Math.max(timeoutMs, 18000), maxRetries, maxBytes);
  }
  if (p.status >= 300 && p.status < 400 && p.location) {
    const nextUrl = new URL(p.location, url);
    if (nextUrl.protocol === "http:") nextUrl.protocol = "https:";
    return read(nextUrl, domain, proxy, depth + 1, retry, timeoutMs, maxRetries, maxBytes);
  }
  return p;
}

async function archivedStore(domain: string) {
  try {
    const id = await getLatestCommonCrawlIndex();
    if (!id) return false;
    const res = await fetch(
      `https://index.commoncrawl.org/${id}-index?url=${encodeURIComponent(domain)}/*&output=json&limit=25&fl=url`,
      { signal: AbortSignal.timeout(1800) },
    );
    return (
      res.ok && /\/(products?|collections?|shop|cart)\//i.test(await res.text())
    );
  } catch {
    return false;
  }
}

function pagePriority(u: string): number {
  const lc = u.toLowerCase();
  if (/\/(contact|contact-us|contactus|get-in-touch|reach-us|kontakt|impressum|support|help|customer)/i.test(lc))
    return 0;
  if (/\/(about|about-us|aboutus|our-story|who-we-are|team|stores|locations|stockists|wholesale|press)/i.test(lc))
    return 1;
  if (/\/(faq|privacy|legal|terms|policies)/i.test(lc))
    return 2;
  return 3;
}

function normalizePageKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname.replace(/\/+$/, "") || "/"}`.toLowerCase();
  } catch {
    return rawUrl.toLowerCase();
  }
}

/**
 * Count actual <h1> tags reliably (outside script/style/noscript/template)
 * to prevent false "Missing H1" flags on JS-heavy storefronts like Gymshark.
 */
export function countRealH1Tags(html: string): number {
  const stripped = html
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const matches = stripped.match(/<h1(?:\s[^>]*)?>/gi);
  return matches ? matches.length : 0;
}

export async function audit(
  b: Candidate,
  q: string,
  options: AuditOptions = {},
): Promise<Lead> {
  const { proxy, onStage, timeoutMs = 12000 } = options;
  const origin = "https://" + b.host;
  const root = new URL(origin);
  const rootDomain = getRootDomain(b.domain);

  onStage?.("Checking robots.txt");
  const r = await read(new URL("/robots.txt", root), b.domain, proxy, 0, 0, Math.min(timeoutMs, 8000), 1, 512_000);
  if (![200, 404, 410].includes(r.status)) throw Error(`Robots HTTP ${r.status}`);
  const rules = robots(origin + "/robots.txt", r.status === 200 ? r.html : "");
  const allowed = (u: string) => rules.isAllowed(u, "LeadscopeBot") !== false;
  if (!allowed(root.href)) throw Error("Blocked by robots.txt");

  onStage?.("Reading homepage");
  const home = await read(root, b.domain, proxy, 0, 0, timeoutMs);
  if (home.status !== 200) {
    throw Error(`Homepage HTTP ${home.status}`);
  }
  if (!/<(body|html)/i.test(home.html)) {
    throw Error("Non-HTML homepage response");
  }
  if (/captcha challenge|just a moment\.\.\.|verify you are human/i.test(home.html)) {
    throw Error("Bot challenge / CAPTCHA");
  }

  const analyze = (p: Page) => analyzeHtml(p.html, p.url, p.status, p.ms);
  const a = analyze(home);
  if (a.javascriptShell || a.wordCount < 5) {
    throw Error("Insufficient rendered content");
  }

  const c = b.country;
  const code = c === "GB" ? "uk" : c.toLowerCase();
  const url = new URL(home.url);
  let html = home.html;
  let lc = html.toLowerCase();
  let text = a.bodyText.toLowerCase();
  const platform =
    /cdn\.shopify\.com|shopify\.theme|window\.shopify|myshopify\.com|shopify-section/i.test(lc)
      ? "Shopify"
      : /woocommerce|wc-add-to-cart|add_to_cart_button/i.test(lc)
        ? "WooCommerce"
        : /mage\/cookies|magento/i.test(lc)
          ? "Magento"
          : /bigcommerce/i.test(lc)
            ? "BigCommerce"
            : /prestashop/i.test(lc)
              ? "PrestaShop"
              : /wixstatic\.com|wix\.com/i.test(lc)
                ? "Wix"
                : /squarespace/i.test(lc)
                  ? "Squarespace"
                  : /wp-content|wordpress/i.test(lc)
                    ? "WordPress"
                    : "Other";

  const geo =
    b.domain.endsWith("." + code) ||
    text.includes(country(c).toLowerCase()) ||
    new RegExp(
      `(lang=["'][a-z]{2}-${c}|addressCountry["']\\s*:\\s*["']${c}["'])`,
      "i",
    ).test(html) ||
    (c === "US" && (/\b[A-Z]{2} \d{5}\b/.test(a.bodyText) || /\$/.test(a.bodyText))) ||
    (c === "GB" && (/£/.test(a.bodyText) || /\bunited kingdom\b|\blondon\b|\buk\b/i.test(a.bodyText))) ||
    (c === "CA" && /\b[A-Z]\d[A-Z] \d[A-Z]\d\b/.test(a.bodyText));

  // Build comprehensive target page queue (internal links + proactive contact/about probes)
  const visitedKeys = new Set<string>([normalizePageKey(home.url)]);
  const candidateUrls: string[] = [];
  const seenCandidates = new Set<string>(visitedKeys);

  const enqueue = (rawUrl: string) => {
    const key = normalizePageKey(rawUrl);
    if (seenCandidates.has(key)) return;
    if (!allowed(rawUrl)) return;
    seenCandidates.add(key);
    candidateUrls.push(rawUrl);
  };

  for (const link of a.links) {
    if (!link.isInternal) continue;
    if (/\.(pdf|jpg|jpeg|png|gif|webp|svg|css|js|xml|zip|mp4)$/i.test(link.targetUrl)) {
      continue;
    }
    if (
      /\/(contact|contact-us|contactus|get-in-touch|reach-us|kontakt|impressum|support|help|customer|about|about-us|aboutus|our-story|who-we-are|team|stores|locations|stockists|wholesale|press|faq|privacy|legal|terms|policies|products?|collections?|shop)/i.test(
        link.targetUrl,
      )
    ) {
      enqueue(link.targetUrl);
    }
  }

  for (const probePath of CONTACT_PROBE_PATHS) {
    enqueue(new URL(probePath, url.origin).href);
  }

  const orderedUrls = candidateUrls
    .sort((x, y) => pagePriority(x) - pagePriority(y))
    .slice(0, MAX_PAGES_PER_DOMAIN - 1);

  const pageUrls: string[] = [home.url];

  // Stream homepage contacts immediately, extract all homepage-only signals,
  // then release the raw homepage HTML buffer BEFORE fetching subpages!
  const contactAcc = createContactAccumulator(b.domain);
  feedHtmlIntoContacts(home.html, contactAcc);
  await yieldToEventLoop();

  const analyzerH1 = a.headingOrder.filter((n) => n === 1).length;
  const rawH1 = countRealH1Tags(home.html);
  const h1Count = Math.max(analyzerH1, rawH1);
  const missingAltCount = a.images.filter((i) => !i.alt || !i.alt.trim()).length;
  const mixedContent = /src=["']http:\/\//i.test(html);
  const hasViewport = /name=["']viewport/i.test(html);
  const strongCart = hasStrongCartSignals(html);
  const ecommerceOk =
    hasEcommerceSignals(html, home.url) && !isLikelyServiceOnly(a.bodyText, strongCart);
  const tech = ["gtag", "googletagmanager", "fbq"]
    .filter((x) => lc.includes(x))
    .join(", ");
  const proofSnippet = text.slice(0, 600);
  const hasHomeContacts =
    contactAcc.emails.size > 0 && contactAcc.socials.size > 0;

  // Release homepage HTML buffers right away so V8 can reclaim them before subpages
  home.html = "";
  html = "";
  lc = "";
  text = "";

  // Kick off sitemap (with retry for deterministic Crawlability score) & optional CC verification in parallel
  const sitemap = new URL("/sitemap.xml", url);
  const sitemapPromise = allowed(sitemap.href)
    ? read(sitemap, b.domain, proxy, 0, 0, 8000, 1, 900_000).catch(() => null)
    : Promise.resolve(null);
  const ccCheckPromise = /shopify|store|e-?commerce|clothing|skincare/i.test(q)
    ? archivedStore(b.domain)
    : Promise.resolve(false);

  const subpageTargets = hasHomeContacts
    ? orderedUrls.slice(0, 2)
    : orderedUrls.slice(0, 4);
  const subpageDeadline = Date.now() + 8500;
  onStage?.(`Scanning ${subpageTargets.length + 1} pages`);

  const crawlSubpageWave = async (urls: string[], perPageTimeoutMs: number) => {
    // Cap to 2 concurrent subpage fetches per audit to keep peak RAM low on 512MB containers
    for (let i = 0; i < urls.length; i += 2) {
      if (Date.now() > subpageDeadline) break;
      const chunk = urls.slice(i, i + 2);
      const fetched = await Promise.all(
        chunk.map((targetUrl) =>
          read(new URL(targetUrl), b.domain, proxy, 0, 0, perPageTimeoutMs, 0, 900_000).catch(() => null),
        ),
      );
      for (const p of fetched) {
        if (!p) continue;
        if (p.status === 200 && /<html/i.test(p.html)) {
          const key = normalizePageKey(p.url);
          if (!visitedKeys.has(key)) {
            visitedKeys.add(key);
            pageUrls.push(p.url);
            feedHtmlIntoContacts(p.html, contactAcc);
          }
        }
        p.html = "";
      }
      await yieldToEventLoop();
      if (contactAcc.emails.size > 0 && contactAcc.socials.size > 0 && pageUrls.length >= 2) {
        break;
      }
    }
  };

  if (subpageTargets.length > 0) {
    await crawlSubpageWave(subpageTargets, 5000);
    if (
      !hasHomeContacts &&
      contactAcc.emails.size === 0 &&
      Date.now() < subpageDeadline &&
      orderedUrls.length > 4
    ) {
      await crawlSubpageWave(orderedUrls.slice(4, MAX_PAGES_PER_DOMAIN - 1), 4500);
    }
  }

  onStage?.(`Extracting contacts (${pageUrls.length} pages)`);
  const [map, ccArchived] = await Promise.all([sitemapPromise, ccCheckPromise]);

  const { score, categories, findings, issues, critical } =
    computeDeterministicSeoScore({
      homeUrl: home.url,
      origin: url.origin,
      sitemapUrl: sitemap.href,
      robotsStatus: r.status,
      robotsText: r.html,
      sitemapStatus: map ? map.status : null,
      sitemapHtml: map ? map.html : null,
      canonical: a.canonical,
      robotsMeta: a.robotsMeta,
      xRobotsTag: home.header,
      redirects: home.redirects,
      title: a.title,
      metaDescription: a.metaDescription,
      h1Count,
      headingOrder: a.headingOrder,
      totalImages: a.images.length,
      missingAltCount,
      wordCount: a.wordCount,
      mixedContent,
      hasViewport,
      hasStructuredData: a.hasStructuredData,
      ogTitle: a.ogTitle,
      ogImage: a.ogImage,
      responseMs: home.ms,
    });

  if (map) map.html = "";
  r.html = "";

  const contacts = finalizeContacts(contactAcc);

  const checks = geo ? ["Region verified"] : [];
  if (ecommerceOk) {
    checks.push("Storefront");
  }
  if (ccArchived) {
    checks.push("Common Crawl verified");
  }

  const storeSize = estimateStoreSize(rootDomain, null, b.size);

  return {
    domain: b.domain,
    rootDomain,
    website: home.url,
    country: c,
    name: b.name,
    platform,
    score,
    issues,
    findings,
    critical,
    niche: q,
    status: "uncertain",
    storeSize,
    source: b.source || "Common Crawl",
    email: contacts.emails.join(", "),
    phone: contacts.phones.join(", "),
    social: contacts.allSocials.join(", "),
    socialLinks: contacts.socialLinks,
    tech,
    proof: proofSnippet,
    categories,
    checks,
    pages: pageUrls,
    auditedAt: new Date().toISOString(),
    proxyUsed: proxy ? proxy.label : "Direct",
  };
}
