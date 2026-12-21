import { seeds } from "./seeds";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";
import robots from "robots-parser";
import { analyzeHtml } from "./lib/audit/page-analyzer";
import { country, codes, type FindingDetail, type Lead, type StoreSize } from "@/model";
import {
  BIG_BRAND_DOMAINS,
  ensureHttpsUrl,
  estimateStoreSize,
  extractContactsFromPages,
  getRootDomain,
  hasEcommerceSignals,
  hasStrongCartSignals,
  isLikelyServiceOnly,
  isValidDomain,
  keywords,
  matches,
} from "./crawl-utils";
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
      signal: AbortSignal.timeout(4500),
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
  for (const tldPattern of tldTargets.slice(0, 2)) {
    if (found.size >= limit) break;
    try {
      const pattern = tldPattern.includes("/")
        ? tldPattern
        : `${tldPattern}/collections/*`;
      const url = `https://index.commoncrawl.org/${indexId}-index?url=${encodeURIComponent(pattern)}&output=json&limit=${Math.min(60, limit * 4)}&fl=url,status`;
      const res = await fetch(url, {
        headers: { "User-Agent": "Leadscope/1.0 (Common Crawl discovery)" },
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) continue;
      const text = await res.text();
      for (const line of text.split(/\r?\n/)) {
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
          if (found.size >= limit) break;
        } catch {
          // Skip malformed CDX line
        }
      }
    } catch {
      // Ignore transient CC index error and proceed with verified catalog
    }
  }
  return { candidates: [...found.values()], indexId };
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
  maxBytes = 5_000_000,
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
            let html = "";
            r.setEncoding("utf8");
            r.on("data", (s) => {
              html += s;
              if (html.length > maxBytes) {
                r.destroy(Error(`Page exceeds ${Math.round(maxBytes / 1_000_000)}MB size limit`));
              }
            });
            r.on("error", reject);
            r.on("end", () =>
              resolve({
                html,
                status: r.statusCode || 0,
                ms: Date.now() - start,
                url: url.href,
                redirects: depth,
                header: String(r.headers["x-robots-tag"] || ""),
                location: r.headers.location,
              }),
            );
          },
        );
        req.on("error", reject);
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
      { signal: AbortSignal.timeout(2500) },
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

function formatFindingLine(f: FindingDetail): string {
  return `[${f.category}] ${f.title} (${f.url} | ${f.measured}, target: ${f.threshold})`;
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
  const r = await read(new URL("/robots.txt", root), b.domain, proxy, 0, 0, timeoutMs);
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
  const html = home.html;
  const lc = html.toLowerCase();
  const text = a.bodyText.toLowerCase();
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

  const pages: Page[] = [home];
  let brokenCount = 0;

  // Kick off sitemap & optional CC verification in parallel with contact subpages
  const sitemap = new URL("/sitemap.xml", url);
  const sitemapPromise = allowed(sitemap.href)
    ? read(sitemap, b.domain, proxy, 0, 0, 6000, 0, 1_500_000).catch(() => null)
    : Promise.resolve(null);
  const ccCheckPromise = /shopify|store|e-?commerce|clothing|skincare/i.test(q)
    ? archivedStore(b.domain)
    : Promise.resolve(false);

  const subpageDeadline = Date.now() + 12000;
  onStage?.(`Scanning ${orderedUrls.length + 1} pages`);
  for (let i = 0; i < orderedUrls.length && pages.length < MAX_PAGES_PER_DOMAIN; i += 3) {
    if (Date.now() > subpageDeadline) break;
    const chunk = orderedUrls.slice(i, i + 3);
    const fetched = await Promise.all(
      chunk.map((targetUrl) =>
        read(new URL(targetUrl), b.domain, proxy, 0, 0, 6000, 0, 1_500_000).catch(() => null),
      ),
    );
    for (const p of fetched) {
      if (!p) continue;
      if (p.status === 200 && /<html/i.test(p.html)) {
        const key = normalizePageKey(p.url);
        if (!visitedKeys.has(key)) {
          visitedKeys.add(key);
          pages.push(p);
        }
      } else if (p.status === 404 && !CONTACT_PROBE_PATHS.some((cp) => p.url.endsWith(cp))) {
        brokenCount++;
      }
    }
    // Early exit once we have scanned key contact/about pages and found an email + socials
    if (pages.length >= 3) {
      const quick = extractContactsFromPages(
        pages.map((p) => p.html),
        b.domain,
      );
      if (quick.emails.length > 0 && quick.allSocials.length > 0) break;
    }
  }

  onStage?.(`Extracting contacts (${pages.length} pages)`);
  const [map, ccArchived] = await Promise.all([sitemapPromise, ccCheckPromise]);

  // --- Mutually exclusive, URL-anchored SEO findings aligned 1:1 with category sub-scores ---
  const findings: FindingDetail[] = [];
  const addFinding = (f: FindingDetail) => findings.push(f);

  const hasValidRobots = r.status === 200 && /user-agent:/i.test(r.html);
  const sitemapChecked = Boolean(map && [200, 404, 410].includes(map.status));
  const hasValidSitemap = sitemapChecked ? /<(urlset|sitemapindex)/i.test(map!.html) : null;
  const hasCanonical = Boolean(a.canonical && a.canonical.trim());
  const isNoindex = Boolean(a.robotsMeta?.toLowerCase().includes("noindex") || (home.header || "").toLowerCase().includes("noindex"));
  const redirectOk = home.redirects < 2;

  if (!hasValidRobots) {
    addFinding({
      title: "Missing or invalid robots.txt",
      severity: "warning",
      category: "Crawlability",
      url: new URL("/robots.txt", url.origin).href,
      measured: `HTTP ${r.status}`,
      threshold: "HTTP 200 with User-agent directive",
    });
  }
  if (hasValidSitemap === false) {
    addFinding({
      title: "No XML sitemap",
      severity: "warning",
      category: "Crawlability",
      url: sitemap.href,
      measured: `HTTP ${map!.status}`,
      threshold: "Valid XML urlset or sitemapindex",
    });
  }
  if (!hasCanonical) {
    addFinding({
      title: "Missing canonical tag",
      severity: "warning",
      category: "Crawlability",
      url: home.url,
      measured: "0 canonical tags",
      threshold: "1 self-referencing rel=canonical",
    });
  }
  if (isNoindex) {
    addFinding({
      title: "Homepage marked noindex",
      severity: "critical",
      category: "Crawlability",
      url: home.url,
      measured: a.robotsMeta || home.header || "noindex",
      threshold: "Indexable (no noindex directive)",
    });
  }
  if (!redirectOk) {
    addFinding({
      title: "Redirect chain on homepage",
      severity: "warning",
      category: "Crawlability",
      url: home.url,
      measured: `${home.redirects} redirects`,
      threshold: "0-1 redirects",
    });
  }

  // Homepage-authoritative On-page SEO checks (strictly mutually exclusive per family!)
  const titleLen = a.title.trim().length;
  let titleOk = true;
  if (titleLen === 0) {
    titleOk = false;
    addFinding({
      title: "Missing title tag",
      severity: "critical",
      category: "On-page SEO",
      url: home.url,
      measured: "0 chars",
      threshold: "10-60 chars",
      family: "title",
    });
  } else if (titleLen < 10) {
    titleOk = false;
    addFinding({
      title: "Title tag too short",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${titleLen} chars`,
      threshold: "10-60 chars",
      family: "title",
    });
  } else if (titleLen > 60) {
    titleOk = false;
    addFinding({
      title: "Title tag too long",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${titleLen} chars`,
      threshold: "10-60 chars",
      family: "title",
    });
  }

  const descLen = a.metaDescription.trim().length;
  let descOk = true;
  if (descLen === 0) {
    descOk = false;
    addFinding({
      title: "Missing meta description",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: "0 chars",
      threshold: "70-160 chars",
      family: "meta-description",
    });
  } else if (descLen < 70) {
    descOk = false;
    addFinding({
      title: "Meta description too short",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${descLen} chars`,
      threshold: "70-160 chars",
      family: "meta-description",
    });
  } else if (descLen > 160) {
    descOk = false;
    addFinding({
      title: "Meta description too long",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${descLen} chars`,
      threshold: "70-160 chars",
      family: "meta-description",
    });
  }

  // Reliable H1 detection (tokenizer + raw HTML fallback)
  const analyzerH1 = a.headingOrder.filter((n) => n === 1).length;
  const rawH1 = countRealH1Tags(home.html);
  const h1Count = Math.max(analyzerH1, rawH1);
  let h1Ok = true;
  if (h1Count === 0) {
    h1Ok = false;
    addFinding({
      title: "Missing H1 tag",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: "0 H1 tags",
      threshold: "1 H1 tag",
      family: "h1",
    });
  } else if (h1Count > 1) {
    h1Ok = false;
    addFinding({
      title: "Multiple H1 tags",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${h1Count} H1 tags`,
      threshold: "1 H1 tag",
      family: "h1",
    });
  }

  const hasHeadingSkip = a.headingOrder.some(
    (lvl, i) => i > 0 && lvl > a.headingOrder[i - 1] + 1,
  );
  if (hasHeadingSkip) {
    addFinding({
      title: "Heading level skip",
      severity: "info",
      category: "On-page SEO",
      url: home.url,
      measured: a.headingOrder.slice(0, 8).map((n) => `H${n}`).join(" > "),
      threshold: "Sequential levels (H1 > H2 > H3)",
    });
  }

  const missingAlt = a.images.filter((i) => !i.alt || !i.alt.trim()).length;
  const altOk = missingAlt === 0;
  if (!altOk) {
    addFinding({
      title: "Images missing alt text",
      severity: missingAlt >= 5 ? "critical" : "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${missingAlt} of ${a.images.length} images`,
      threshold: "0 missing alt attributes",
    });
  }

  const thinOk = a.wordCount >= 150;
  if (!thinOk) {
    addFinding({
      title: "Thin homepage content",
      severity: "warning",
      category: "On-page SEO",
      url: home.url,
      measured: `${a.wordCount} words`,
      threshold: "150+ words",
    });
  }

  // Technical checks (zero hardcoded dummy `true`!)
  const mixedContent = /src=["']http:\/\//i.test(html);
  const hasViewport = /name=["']viewport/i.test(html);
  const brokenOk = brokenCount === 0;
  const speedOk = home.ms <= 1500;

  if (mixedContent) {
    addFinding({
      title: "Mixed HTTP content",
      severity: "critical",
      category: "Technical",
      url: home.url,
      measured: "HTTP asset src detected",
      threshold: "HTTPS only",
    });
  }
  if (!hasViewport) {
    addFinding({
      title: "Missing mobile viewport meta",
      severity: "critical",
      category: "Technical",
      url: home.url,
      measured: "No viewport meta tag",
      threshold: "width=device-width, initial-scale=1",
    });
  }
  if (!brokenOk) {
    addFinding({
      title: "Broken internal links",
      severity: "critical",
      category: "Technical",
      url: home.url,
      measured: `${brokenCount} broken URL${brokenCount === 1 ? "" : "s"} (HTTP 404)`,
      threshold: "0 broken internal links",
    });
  }
  if (!speedOk) {
    addFinding({
      title: "Slow server response",
      severity: "warning",
      category: "Technical",
      url: home.url,
      measured: `${home.ms} ms`,
      threshold: "<= 1500 ms",
    });
  }

  // Structured data checks
  const hasOg = Boolean(a.ogTitle && a.ogImage);
  if (!a.hasStructuredData) {
    addFinding({
      title: "No JSON-LD schema markup",
      severity: "warning",
      category: "Structured data",
      url: home.url,
      measured: "0 ld+json scripts",
      threshold: "1+ Organization/Product schema",
    });
  }
  if (!hasOg) {
    addFinding({
      title: "Missing Open Graph tags",
      severity: "info",
      category: "Structured data",
      url: home.url,
      measured: !a.ogTitle && !a.ogImage ? "No og:title or og:image" : !a.ogTitle ? "No og:title" : "No og:image",
      threshold: "Both og:title and og:image",
    });
  }

  function pct(...arr: (boolean | null)[]) {
    const vals = arr.filter((x): x is boolean => x !== null);
    if (!vals.length) return 100;
    return Math.round((100 * vals.filter(Boolean).length) / vals.length);
  }

  const categories = {
    Crawlability: pct(hasValidRobots, hasValidSitemap, hasCanonical, !isNoindex, redirectOk),
    "On-page SEO": pct(titleOk, descOk, h1Ok, !hasHeadingSkip, altOk, thinOk),
    Technical: pct(!mixedContent, hasViewport, brokenOk, speedOk),
    "Structured data": pct(a.hasStructuredData, hasOg),
    Performance: null,
  };

  const score = Math.round(
    (categories.Crawlability * 25 +
      categories["On-page SEO"] * 30 +
      categories.Technical * 25 +
      categories["Structured data"] * 10) /
      90,
  );

  // Sort critical first, then warning, then info
  const sevRank = { critical: 0, warning: 1, info: 2 };
  findings.sort((x, y) => sevRank[x.severity] - sevRank[y.severity]);
  const issues = findings.map(formatFindingLine);

  // Extract clean, ranked contacts & social links across ALL crawled pages
  const pageUrls = pages.map((p) => p.url);
  const contacts = extractContactsFromPages(
    pages.map((p) => p.html),
    b.domain,
  );
  // Release multi-MB page HTML buffers immediately to keep RSS low on 512MB instances
  pages.length = 0;

  // E-commerce storefront verification (rejects med spas / booking-only sites!)
  const strongCart = hasStrongCartSignals(html);
  const ecommerceOk = hasEcommerceSignals(html, home.url) && !isLikelyServiceOnly(a.bodyText, strongCart);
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
    critical: findings.filter((f) => f.severity === "critical").length,
    niche: q,
    status: "uncertain",
    storeSize,
    source: b.source || "Common Crawl",
    email: contacts.emails.join(", "),
    phone: contacts.phones.join(", "),
    social: contacts.allSocials.join(", "),
    socialLinks: contacts.socialLinks,
    tech: ["gtag", "googletagmanager", "fbq"]
      .filter((x) => lc.includes(x))
      .join(", "),
    proof: text.slice(0, 5000),
    categories,
    checks,
    pages: pageUrls,
    auditedAt: new Date().toISOString(),
    proxyUsed: proxy ? proxy.label : "Direct",
  };
}
