import { seeds } from "./seeds";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";
import robots from "robots-parser";
import { analyzeHtml } from "./lib/audit/page-analyzer";
import { runPageReporters } from "./lib/audit/issues/page-reporters";
import { getIssueDescriptor } from "@/shared/audit-issues";
import { country, codes, type Lead } from "@/model";
import {
  ensureHttpsUrl,
  extractContactsFromPages,
  isValidDomain,
  keywords,
  matches,
} from "./crawl-utils";
import { httpsRequestViaProxy, type ResolvedProxy } from "./proxy-manager";

export { keywords, matches };

export const sleep = (n: number) => new Promise((r) => setTimeout(r, n));

export type Candidate = {
  domain: string;
  host: string;
  country: string;
  name: string;
  tags: string;
};

export type AuditOptions = {
  proxy?: ResolvedProxy | null;
  onStage?: (stage: string) => void;
};

const OVERPASS_FALLBACKS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

const CONTACT_PROBE_PATHS = [
  "/contact",
  "/contact-us",
  "/contactus",
  "/pages/contact",
  "/pages/contact-us",
  "/about",
  "/about-us",
  "/pages/about",
  "/pages/about-us",
  "/support",
  "/impressum",
  "/kontakt",
];

const MAX_PAGES_PER_DOMAIN = 12;

function extractCandidateFromTags(
  t: Record<string, string> | undefined,
  fallbackCountry: string,
  blocked: string[],
): Candidate | null {
  if (!t) return null;
  const rawSite = t.website || t["contact:website"] || t.url;
  if (!rawSite) return null;
  const parsed = ensureHttpsUrl(rawSite);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  const domain = host.replace(/^www\./, "");
  if (
    !isValidDomain(domain) ||
    blocked.includes(domain) ||
    /(facebook|instagram|twitter|x\.com|linktr|linkedin|tiktok|youtube)\./.test(domain)
  ) {
    return null;
  }
  const tagCountry = (t["addr:country"] || "").toUpperCase();
  if (tagCountry && tagCountry !== fallbackCountry) return null;
  return {
    host,
    domain,
    name: t.name || domain,
    country: fallbackCountry,
    tags: [t.shop, t.office, t.craft, t.leisure, t.amenity].filter(Boolean).join(" "),
  };
}

async function queryNominatim(
  query: string,
  countryCode: string,
  cap: number,
  blocked: string[],
): Promise<Candidate[]> {
  const cleanQ =
    keywords(query)
      .map((k) => k.split("|")[0])
      .join(" ")
      .trim() || query.trim();
  const searchQuery = `${cleanQ} ${country(countryCode)}`;
  const url =
    "https://nominatim.openstreetmap.org/search?" +
    new URLSearchParams({
      q: searchQuery,
      countrycodes: countryCode.toLowerCase(),
      format: "json",
      extratags: "1",
      addressdetails: "1",
      limit: String(Math.min(50, Math.max(15, cap * 2))),
    });
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Leadscope/1.0 (business website discovery; OSM Nominatim)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("json")) throw new Error("Nominatim returned non-JSON response");
  const rows = (await res.json()) as Array<{
    name?: string;
    type?: string;
    class?: string;
    address?: { country_code?: string };
    extratags?: Record<string, string>;
  }>;
  if (!Array.isArray(rows)) throw new Error("Nominatim invalid payload");

  const found: Candidate[] = [];
  for (const row of rows) {
    const cc = (row.address?.country_code || countryCode).toUpperCase();
    const tags: Record<string, string> = {
      ...(row.extratags || {}),
      name: row.name || row.extratags?.name || "",
      "addr:country": cc,
      [row.class || "shop"]: row.type || "",
    };
    const candidate = extractCandidateFromTags(tags, countryCode, blocked);
    if (candidate) found.push(candidate);
  }
  return found;
}

async function queryOverpass(
  data: string,
): Promise<{ elements: Array<{ tags?: Record<string, string> }> }> {
  const endpoints = process.env.OVERPASS_ENDPOINT
    ? [process.env.OVERPASS_ENDPOINT, ...OVERPASS_FALLBACKS]
    : OVERPASS_FALLBACKS;

  let lastError: unknown;
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(`${endpoint}?${new URLSearchParams({ data })}`, {
        headers: {
          "User-Agent": "Leadscope/1.0 (business website directory; OSM discovery)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status} from ${endpoint}`);
        continue;
      }
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("json")) {
        lastError = new Error(`Non-JSON response from ${endpoint}`);
        continue;
      }
      const json = (await res.json()) as {
        remark?: string;
        elements?: Array<{ tags?: Record<string, string> }>;
      };
      if (json.remark || !Array.isArray(json.elements)) {
        lastError = new Error(json.remark || `Invalid response from ${endpoint}`);
        continue;
      }
      return { elements: json.elements };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Overpass unavailable");
}

export async function discover(
  query: string,
  region: string,
  cap: number,
  blocked: string[],
) {
  const areas =
    region === "North America"
      ? codes.slice(0, 2)
      : region === "Europe"
        ? codes.slice(2)
        : codes.filter((c) => country(c) === region);
  const terms =
    keywords(query).join("|") ||
    "clothes|cosmetics|shoes|gift|furniture|pet|computer|electronics|jewelry";
  const out = new Map<string, Candidate>();
  let success = false;
  let fallback = false;
  let usedNominatim = false;

  // 1. Fast OpenStreetMap Nominatim search first
  const nomAreas = areas.slice(0, Math.min(areas.length, region === "Europe" ? 6 : areas.length));
  for (let idx = 0; idx < nomAreas.length && out.size < cap; idx++) {
    const c = nomAreas[idx];
    try {
      const found = await queryNominatim(query, c, cap - out.size, blocked);
      success = true;
      usedNominatim = true;
      for (const candidate of found) {
        if (!out.has(candidate.domain)) {
          out.set(candidate.domain, candidate);
          if (out.size >= cap) break;
        }
      }
    } catch {
      // Fall through to Overpass
    }
    if (nomAreas.length > 1 && idx < nomAreas.length - 1 && out.size < cap) {
      await sleep(1050);
    }
  }

  // 2. Supplement via Overpass interpreter if still sparse
  if (out.size < cap && (!usedNominatim || out.size < Math.min(cap, 4))) {
    const ovAreas = areas.slice(0, Math.min(areas.length, 4));
    for (const c of ovAreas) {
      if (out.size >= cap) break;
      const filters = ["shop", "office", "craft", "amenity"]
        .map((k) => `nwr[${k}~"${terms}",i][~"^(contact:)?website$"~"."](area.a);`)
        .join("");
      const data = `[out:json][timeout:8];area["ISO3166-1"="${c}"][admin_level=2]->.a;(${filters});out tags ${cap};`;
      try {
        const json = await queryOverpass(data);
        success = true;
        for (const el of json.elements) {
          const candidate = extractCandidateFromTags(el.tags, c, blocked);
          if (candidate && !out.has(candidate.domain)) {
            out.set(candidate.domain, candidate);
            if (out.size >= cap) break;
          }
        }
      } catch {
        break;
      }
    }
  }

  // 3. Local business directory supplement
  if (out.size < cap) {
    const kws = keywords(query);
    for (const b of seeds) {
      if (
        areas.includes(b.country) &&
        !blocked.includes(b.domain) &&
        !out.has(b.domain) &&
        kws.every((w) => new RegExp(w, "i").test(`${b.tags} ${b.name}`))
      ) {
        out.set(b.domain, b);
        fallback = true;
        if (out.size >= cap) break;
      }
    }
  }

  if (!success && !out.size) {
    throw Error(
      "OpenStreetMap is unavailable and no local directory entries match. Please retry later.",
    );
  }
  return { candidates: [...out.values()], fallback };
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
): Promise<Page> {
  if (
    depth > 4 ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hostname.replace(/^www\./, "").toLowerCase() !== domain
  ) {
    throw Error("Unsupported redirect");
  }

  const start = Date.now();
  let p: Page & { location?: string };

  if (proxy) {
    const res = await httpsRequestViaProxy(
      url.hostname,
      `${url.pathname}${url.search}`,
      {
        "User-Agent":
          "Mozilla/5.0 (compatible; LeadscopeBot/1.0; +https://leadscope.local)",
        Accept: "text/html,text/plain,application/xml",
      },
      proxy,
      9000,
    );
    const loc = Array.isArray(res.headers.location)
      ? res.headers.location[0]
      : res.headers.location;
    p = {
      html: res.body,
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
          headers: {
            "User-Agent":
              "Mozilla/5.0 (compatible; LeadscopeBot/1.0; +https://leadscope.local)",
            Accept: "text/html,text/plain,application/xml",
          },
          signal: AbortSignal.timeout(9000),
        },
        (r) => {
          let html = "";
          r.setEncoding("utf8");
          r.on("data", (s) => {
            html += s;
            if (html.length > 2_500_000) {
              r.destroy(Error("Page exceeds size limit"));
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

  if ([429, 503].includes(p.status) && retry < 1) {
    await sleep(900);
    return read(url, domain, proxy, depth, retry + 1);
  }
  if (p.status >= 300 && p.status < 400 && p.location) {
    const nextUrl = new URL(p.location, url);
    if (nextUrl.protocol === "http:") nextUrl.protocol = "https:";
    return read(nextUrl, domain, proxy, depth + 1, retry);
  }
  return p;
}

async function archivedStore(domain: string) {
  try {
    const list = (await (
      await fetch("https://index.commoncrawl.org/collinfo.json", {
        signal: AbortSignal.timeout(3500),
      })
    ).json()) as Array<{ id?: string }>;
    const id = list?.[0]?.id || "";
    if (!/^CC-MAIN-\d+-\d+$/.test(id)) return false;
    const res = await fetch(
      `https://index.commoncrawl.org/${id}-index?url=${encodeURIComponent(domain)}/*&output=json&limit=50&fl=url`,
      { signal: AbortSignal.timeout(4500) },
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

export async function audit(
  b: Candidate,
  q: string,
  options: AuditOptions = {},
): Promise<Lead> {
  const { proxy, onStage } = options;
  const origin = "https://" + b.host;
  const root = new URL(origin);

  onStage?.("Checking robots.txt");
  const r = await read(new URL("/robots.txt", root), b.domain, proxy);
  if (![200, 404, 410].includes(r.status)) throw Error("Robots unavailable");
  const rules = robots(origin + "/robots.txt", r.status === 200 ? r.html : "");
  const allowed = (u: string) => rules.isAllowed(u, "LeadscopeBot") !== false;
  if (!allowed(root.href)) throw Error("Robots exclusion");

  onStage?.("Reading homepage");
  const home = await read(root, b.domain, proxy);
  if (
    home.status !== 200 ||
    !/<(body|html)/i.test(home.html) ||
    /captcha challenge|just a moment\.\.\.|verify you are human/i.test(home.html)
  ) {
    throw Error("Homepage blocked or unavailable");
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
    [
      "Shopify",
      "WooCommerce",
      "Magento",
      "BigCommerce",
      "PrestaShop",
      "Wix",
      "Squarespace",
      "WordPress",
    ].find((s) => lc.includes(s.toLowerCase())) ||
    (lc.includes("wp-content") ? "WordPress" : "Other");
  const geo =
    b.domain.endsWith("." + code) ||
    text.includes(country(c).toLowerCase()) ||
    new RegExp(
      `(lang=["'][a-z]{2}-${c}|addressCountry["']\\s*:\\s*["']${c}["'])`,
      "i",
    ).test(html) ||
    (c === "US" && /\b[A-Z]{2} \d{5}\b/.test(a.bodyText)) ||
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

  // Proactively probe common contact/about paths if not already linked
  for (const probePath of CONTACT_PROBE_PATHS) {
    enqueue(new URL(probePath, url.origin).href);
  }

  const orderedUrls = candidateUrls
    .sort((x, y) => pagePriority(x) - pagePriority(y))
    .slice(0, MAX_PAGES_PER_DOMAIN - 1);

  const pages: Page[] = [home];
  let broken = false;

  // Crawl subpages in parallel batches of 4 for speed
  onStage?.(`Scanning ${orderedUrls.length + 1} pages`);
  for (let i = 0; i < orderedUrls.length && pages.length < MAX_PAGES_PER_DOMAIN; i += 4) {
    const chunk = orderedUrls.slice(i, i + 4);
    const fetched = await Promise.all(
      chunk.map((targetUrl) =>
        read(new URL(targetUrl), b.domain, proxy).catch(() => null),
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
        broken = true;
      }
    }
  }

  onStage?.(`Extracting contacts (${pages.length} pages)`);
  const sitemap = new URL("/sitemap.xml", url);
  const map = allowed(sitemap.href)
    ? await read(sitemap, b.domain, proxy).catch(() => null)
    : null;

  const reports = pages.slice(0, 6).map((p) => {
    const x = analyze(p);
    const h = (n: number) => x.headingOrder.filter((y) => y === n).length;
    return runPageReporters({
      ...x,
      id: p.url,
      fetchClass: "success",
      canonicalUrl: x.canonical,
      xRobotsTag: p.header,
      headerCanonicalUrl: null,
      h1Count: h(1),
      h2Count: h(2),
      h3Count: h(3),
      h4Count: h(4),
      h5Count: h(5),
      h6Count: h(6),
      contentHash: null,
      isHtml: true,
      htmlBytes: p.html.length,
      rateLimited: false,
      imagesTotal: x.images.length,
      imagesMissingAlt: x.images.filter((i) => !i.alt).length,
      isIndexable: !x.robotsMeta?.includes("noindex"),
      crawlDepth: 0,
      inSitemap: false,
    });
  });

  const flags = [...new Set(reports.flat().map((i) => i.issueType as string))];
  const has = (...s: string[]) => s.some((x) => flags.includes(x));
  const extras: string[] = [];
  function check(ok: boolean, label: string) {
    if (!ok) extras.push(label);
    return ok;
  }
  function pct(...arr: (boolean | null)[]) {
    const vals = arr.filter((x): x is boolean => x !== null);
    if (!vals.length) return 100;
    return Math.round((100 * vals.filter(Boolean).length) / vals.length);
  }
  const categories = {
    Crawlability: pct(
      check(
        r.status === 200 && /user-agent:/i.test(r.html),
        "Missing or invalid robots.txt",
      ),
      map && [200, 404, 410].includes(map.status)
        ? check(/<(urlset|sitemapindex)/i.test(map.html), "No XML sitemap")
        : null,
      check(!!a.canonical, "Missing canonical tag"),
      !has("noindex-page", "canonical-conflict", "canonicalized-page"),
      check(home.redirects < 2, "Redirect chain"),
    ),
    "On-page SEO": pct(
      !flags.some((f) => f.includes("title")),
      !flags.some((f) => f.includes("meta-description")),
      !has("missing-h1", "multiple-h1"),
      !has("heading-order-skip"),
      !has("images-missing-alt"),
      !has("thin-content"),
    ),
    Technical: pct(
      check(!/src=["']http:\/\//i.test(html), "Mixed content"),
      check(/name=["']viewport/i.test(html), "Missing mobile viewport"),
      check(!broken, "Broken internal links"),
      true,
    ),
    "Structured data": pct(
      check(a.hasStructuredData, "No schema markup"),
      check(!!a.ogTitle && !!a.ogImage, "Missing Open Graph tags"),
    ),
    Performance: null,
  };
  const score = Math.round(
    (categories.Crawlability * 25 +
      categories["On-page SEO"] * 30 +
      categories.Technical * 25 +
      categories["Structured data"] * 10) /
      90,
  );
  const descriptors = flags
    .map(getIssueDescriptor)
    .sort(
      (x, y) =>
        Number(y?.severity === "critical") - Number(x?.severity === "critical"),
    );
  const issues = [
    ...descriptors.map((d) => d?.title || "Page issue"),
    ...extras,
  ];

  // Extract clean, ranked contacts & social links across ALL crawled pages
  const contacts = extractContactsFromPages(
    pages.map((p) => p.html),
    b.domain,
  );

  const checks = geo ? ["Region verified"] : [];
  if (/add.to.cart|checkout|\/cart|\/products\//i.test(html)) {
    checks.push("Storefront");
  }
  if (/shopify|store|e-?commerce/i.test(q) && (await archivedStore(b.domain))) {
    checks.push("Common Crawl storefront paths");
  }

  return {
    domain: b.domain,
    website: home.url,
    country: c,
    name: b.name,
    platform,
    score,
    issues,
    critical: descriptors.filter((d) => d?.severity === "critical").length,
    niche: q,
    status: "uncertain",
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
    pages: pages.map((p) => p.url),
    auditedAt: new Date().toISOString(),
    proxyUsed: proxy ? proxy.label : "Direct",
  };
}
