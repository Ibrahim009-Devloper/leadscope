import { Parser } from "htmlparser2";
import type { Lead, SocialLinks, StoreSize } from "@/model";

const aliases: Record<string, string> = {
  skincare: "cosmetics|beauty|skincare|skin care|serum|moisturizer|cleanser",
  roofing: "roofer|roofing",
  pet: "pet|dog|cat",
  clothing: "clothes|clothing|fashion|apparel|wear|dress|shirt|jacket|hoodie|knitwear|denim|outerwear|garment",
  apparel: "clothes|clothing|fashion|apparel|wear|dress|shirt|jacket|hoodie|knitwear",
  fashion: "clothes|clothing|fashion|apparel|wear|dress|boutique|style",
  coffee: "coffee|cafe|roaster|espresso",
  dental: "dentist|dental",
  florists: "florist|flower|bouquet",
  shoes: "shoes|sneaker|footwear|boot",
  restaurants: "restaurant",
  bakery: "bakery|bread|pastry|cake",
  fitness: "fitness|gym|activewear|sportswear",
  law: "lawyer",
  real: "estate_agent",
  furniture: "furniture|sofa|chair|table|homeware",
  jewelry: "jewelry|jewellery|ring|necklace|bracelet|earring",
  jewellery: "jewelry|jewellery|ring|necklace|bracelet|earring",
};

const STOP_WORDS = new Set([
  "e",
  "commerce",
  "ecommerce",
  "store",
  "stores",
  "online",
  "shop",
  "shops",
  "contractors",
  "shopify",
  "woocommerce",
  "bigcommerce",
  "magento",
  "businesses",
  "brand",
  "brands",
  "uk",
  "us",
  "usa",
  "small",
  "mid",
]);

const IRRELEVANT_FOR_BEAUTY_RE =
  /\b(computer repair|pc repair|it support|laptop|hardware|software|roofing|plumber|plumbing|hvac|dentist|dental clinic|med ?spa|medical spa|botox|filler|injectables?|book (an )?appointment|consultation|laser clinic|orthodontist|law firm|attorney|accountant|real estate)\b/i;

export function keywords(q: string): string[] {
  return (
    q
      .toLowerCase()
      .match(/[\p{L}0-9]+/gu)
      ?.filter((s) => s.length > 1 && !STOP_WORDS.has(s))
      .map((s) => aliases[s] || s.replace(/s$/, "")) || []
  );
}

export function hasEcommerceSignals(html: string, pageUrl = ""): boolean {
  const lc = html.toLowerCase();
  const strongSignals = [
    /\/(cart|checkout|products?|collections?|shop\/products?|product-category)\b/i.test(lc),
    /\b(add[-_\s]?to[-_\s]?(cart|bag|basket)|buy now|shopping[-_\s]?(cart|bag)|proceed to checkout)\b/i.test(lc),
    /\b(cdn\.shopify\.com|shopify\.theme|window\.shopify|myshopify\.com|shopify-section)\b/i.test(lc),
    /\b(woocommerce|wc-add-to-cart|add_to_cart_button|bigcommerce|prestashop|mage\/cookies)\b/i.test(lc),
    /"@type"\s*:\s*"product"/i.test(lc),
    /\/(products?|collections?|shop)\//i.test(pageUrl),
  ];
  const strongCount = strongSignals.filter(Boolean).length;
  const hasPrice = /([$£€]\s?\d{1,4}(?:[.,]\d{2})?)\b/.test(html);
  return strongCount >= 2 || (strongCount >= 1 && hasPrice);
}

export function hasStrongCartSignals(html: string): boolean {
  const lc = html.toLowerCase();
  const hasCartAction =
    /\b(add[-_\s]?to[-_\s]?(cart|bag|basket)|cart-drawer|cart-count|\/cart\b|\/checkout\b)\b/i.test(lc);
  const hasCatalog =
    /\/(products?|collections?)\/|"@type"\s*:\s*"product"/i.test(lc);
  return hasCartAction && hasCatalog;
}

export function isLikelyServiceOnly(text: string, strongCart: boolean): boolean {
  if (strongCart) return false;
  return /\b(med\s?spa|medical spa|book (now|online|an? appointment|consultation)|schedule (an? )?(appointment|visit|consultation)|injectables?|botox|dermal filler|laser hair removal|microneedling|aesthetic clinic|dental clinic|orthodontist|chiropractic|physiotherapy|law firm|attorney at law|roofing contractor|plumbing service)\b/i.test(
    text,
  );
}

export function matches(q: string, l: Lead, tags: string): boolean {
  const kws = keywords(q);
  const text = `${l.name} ${tags} ${l.proof || ""} ${l.domain}`.toLowerCase();
  const kwMatch =
    kws.length === 0 ||
    kws.every((s) => s.split("|").some((w) => w.length > 1 && text.includes(w)));
  if (!kwMatch) return false;

  // Reject clearly irrelevant categories (e.g. PC repair inside skincare)
  if (/skincare|cosmetic|beauty/i.test(q) && IRRELEVANT_FOR_BEAUTY_RE.test(`${l.name} ${l.domain} ${(l.proof || "").slice(0, 1200)}`)) {
    if (!l.checks?.includes("Storefront")) return false;
    if (/\b(pc|computer|laptop|it support)\b/i.test(`${l.name} ${l.domain}`)) return false;
  }

  // Platform filter only if explicitly requested in query
  if (/shopify/i.test(q) && l.platform !== "Shopify") return false;
  if (/woocommerce/i.test(q) && l.platform !== "WooCommerce") return false;

  // E-commerce queries must verify Storefront signals
  if (/e-?commerce|online store|store|shop|shopify|woocommerce|clothing|apparel|fashion|skincare|beauty|shoes|pet|jewelry|jewellery/i.test(q)) {
    if (!l.checks?.includes("Storefront")) return false;
  }

  return true;
}

const MULTI_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "me.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.jp",
  "co.za",
  "co.in",
  "com.br",
  "com.mx",
  "com.sg",
  "com.hk",
]);

export function getRootDomain(domain: string): string {
  const clean = normalizeDomain(domain);
  const parts = clean.split(".").filter(Boolean);
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

export const BIG_BRAND_DOMAINS = new Set([
  "gymshark.com",
  "allbirds.com",
  "everlane.com",
  "huckberry.com",
  "glossier.com",
  "tatcha.com",
  "supergoop.com",
  "maccosmetics.com",
  "maccosmetics.co.uk",
  "sephora.com",
  "ulta.com",
  "nike.com",
  "adidas.com",
  "zara.com",
  "hm.com",
  "asos.com",
  "uniqlo.com",
  "patagonia.com",
  "lululemon.com",
  "chewy.com",
  "westelm.com",
  "wayfair.com",
  "amazon.com",
  "ebay.com",
  "etsy.com",
  "walmart.com",
  "target.com",
  "nordstrom.com",
  "theordinary.com",
  "deciem.com",
  "boots.com",
  "johnlewis.com",
  "selfridges.com",
  "sezane.com",
  "revolve.com",
  "fashionnova.com",
  "boohoo.com",
  "prettylittlething.com",
  "shein.com",
  "1800flowers.com",
]);

export function estimateStoreSize(
  domain: string,
  pageRank?: number | null,
  knownSize?: StoreSize,
): StoreSize {
  if (knownSize) return knownSize;
  const root = getRootDomain(domain);
  if (BIG_BRAND_DOMAINS.has(root) || BIG_BRAND_DOMAINS.has(normalizeDomain(domain))) {
    return "large";
  }
  if (typeof pageRank === "number") {
    if (pageRank >= 5.5) return "large";
    if (pageRank >= 3.5) return "mid";
    return "small";
  }
  return "small";
}

export function normalizeDomain(input: unknown): string {
  return String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split("?")[0]
    .split("#")[0]
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

export function isValidDomain(domain: string): boolean {
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain) && domain.length <= 253;
}

export function ensureHttpsUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed.replace(/^http:\/\//i, "https://")
    : `https://${trimmed.replace(/^\/+/, "")}`;
  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname || !isValidDomain(parsed.hostname.replace(/^www\./, "").toLowerCase())) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const VALID_TLDS = new Set([
  "com", "co", "io", "net", "org", "edu", "gov", "info", "biz", "me", "us", "uk", "ca", "au",
  "de", "fr", "nl", "es", "it", "se", "no", "dk", "fi", "ie", "eu", "be", "at", "ch", "pl",
  "pt", "cz", "hu", "ro", "bg", "gr", "hr", "sk", "si", "ee", "lv", "lt", "lu", "mt", "cy",
  "is", "li", "nz", "za", "in", "sg", "hk", "jp", "kr", "br", "mx", "ae", "il", "tr", "ai",
  "app", "dev", "tv", "cc", "gg", "im", "ly", "fm", "shop", "store", "beauty", "skin", "studio",
  "boutique", "fashion", "wear", "clothing", "design", "style", "life", "world", "club", "nyc",
  "london", "paris", "berlin", "online", "site", "space", "tech", "email", "care", "health",
  "art", "gallery", "coffee", "pet", "pets", "home", "living", "goods", "supply", "works",
  "agency", "digital", "media", "press", "group", "inc", "ltd", "llc", "global", "pro", "xyz",
]);

const PLACEHOLDER_LOCAL_RE =
  /^(no[-_.]?reply|noreply|donotreply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|bounce|postmaster|sentry|xxx+|test|testing|demo|sample|placeholder|example|your[-_.]?email|your[-_.]?name|email|name|user|username|someone|john\.?doe|jane\.?doe|firstname|lastname|abc|foo|bar|admin\.?test|careers?|jobs?|recruitment|hiring|copyright|dmca|abuse)$/i;

const PLACEHOLDER_DOMAIN_RE =
  /(^|\.)(example\.(com|org|net|edu)|domain\.(com|co|org|net)|yourdomain\.[a-z]+|yoursite\.[a-z]+|mysite\.[a-z]+|yourstore\.[a-z]+|company\.(com|org|net)|email\.(com|org|net)|test\.(com|org|net)|placeholder\.[a-z]+|foo\.com|bar\.com|xxx\.xxx|abc\.com|sample\.com)$/i;

const THIRD_PARTY_SAAS_DOMAINS = new Set([
  "shopify.com",
  "myshopify.com",
  "shopifycdn.com",
  "squarespace.com",
  "wix.com",
  "wixpress.com",
  "wixstatic.com",
  "webflow.com",
  "wordpress.org",
  "wordpress.com",
  "automattic.com",
  "godaddy.com",
  "cloudflare.com",
  "sentry.io",
  "sentry-next.wixpress.com",
  "google.com",
  "googleapis.com",
  "gstatic.com",
  "googleusercontent.com",
  "facebook.com",
  "fb.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "tiktok.com",
  "youtube.com",
  "pinterest.com",
  "trustpilot.com",
  "klaviyo.com",
  "gorgias.com",
  "zendesk.com",
  "intercom.io",
  "intercom.com",
  "mailchimp.com",
  "hubspot.com",
  "stripe.com",
  "paypal.com",
  "klarna.com",
  "afterpay.com",
  "gravatar.com",
  "typeform.com",
  "calendly.com",
  "adobe.com",
  "typekit.net",
  "apple.com",
  "microsoft.com",
  "amazon.com",
  "github.com",
  "jsdelivr.net",
  "unpkg.com",
  "fontawesome.com",
  "cookiebot.com",
  "onetrust.com",
  "hotjar.com",
  "segment.io",
  "bugsnag.com",
  "rollbar.com",
  "newrelic.com",
  "datadoghq.com",
  "schema.org",
  "w3.org",
]);

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/\\u003e|\\u003c|\\u0022|\\u0027/gi, " ")
    .replace(/\\u0040/gi, "@");
}

export function decodeCloudflareEmail(hex: string): string | null {
  const clean = hex.trim();
  if (!/^[0-9a-f]{6,}$/i.test(clean) || clean.length % 2 !== 0) return null;
  try {
    const key = parseInt(clean.slice(0, 2), 16);
    let out = "";
    for (let i = 2; i < clean.length; i += 2) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16) ^ key);
    }
    return out;
  } catch {
    return null;
  }
}

export function cleanEmail(raw: string, siteDomain?: string): string | null {
  let decoded = decodeHtmlEntities(raw);
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep original if malformed URI encoding
  }
  let email = decoded
    .replace(/^mailto\s*:?\s*(?=[a-z0-9._%+-]+@)/i, "")
    .split("?")[0]
    .split("#")[0]
    .trim()
    .toLowerCase();

  // Strip escaped prefix artifacts like "u003einfo@foo.com", "20info@foo.com", "3einfo@foo.com"
  email = email.replace(/^(u003[ce]|u002[027]|x20|x3[ce]|20|3e|3c|0a|0d)/i, "");
  // Strip glued mailto prefix without colon (e.g. "mailtoinfo@herbivorebotanicals.com")
  email = email.replace(/^(?:mailto:?)+(?=[a-z0-9._%+-]{2,}@)/i, "");
  // Strip glued phone numbers / digits directly before local part (e.g. "718-366-3540info@honeycosmetic.com")
  email = email.replace(/^(?:\+?\d[\d\s().-]{6,})(?=[a-z][a-z0-9._%+-]*@)/i, "");
  email = email.replace(/^[<("'\[\\\/\s:;,]+|[>)"'\]\\\/\s:;,!.]+$/g, "");

  const embedded = email.match(/^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,14}$/i);
  if (!embedded) {
    // Fall back to matching inside noisy string only if clean boundary follows
    const inner = email.match(/(?:^|[^a-z0-9._%+-])([a-z][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,14})(?:$|[^a-z0-9])/i);
    if (!inner) return null;
    email = inner[1].toLowerCase().replace(/^(?:mailto:?)+(?=[a-z0-9._%+-]{2,}@)/i, "");
  } else {
    email = embedded[0].toLowerCase().replace(/^(?:mailto:?)+(?=[a-z0-9._%+-]{2,}@)/i, "");
  }

  if (email.length < 6 || email.length > 100) return null;
  const atIdx = email.indexOf("@");
  const local = email.slice(0, atIdx);
  const host = email.slice(atIdx + 1);
  if (!local || !host || local.includes("..") || host.includes("..")) return null;
  if (/^\d+$/.test(local) || local.length > 48) return null;
  // Reject glued phone digits at start of local part like "3663540info@"
  if (/^\d{4,}[a-z]/.test(local)) return null;

  // Reject image retina / asset patterns like icon@2x.png or lib@1.2.3
  if (/^\d+x(\.|$)/.test(host) || /^v?\d+\.\d+/.test(host)) return null;

  const hostParts = host.split(".");
  if (hostParts.length < 2) return null;
  const tld = hostParts[hostParts.length - 1];
  if (!VALID_TLDS.has(tld)) return null;
  // Note: "press" is a valid TLD (.press), so still block accidental ".compress" glued onto ".com"!
  if (/\.(com|org|net|edu|gov)(press|media|shop|store|studio|care|info|art|club|life|world|site|online|tech|group|design|email)$/.test(host)) {
    return null;
  }

  // Reject hex/hash-like local parts (e.g. Sentry / tracking IDs)
  if (/^[0-9a-f]{16,}$/i.test(local)) return null;
  if (PLACEHOLDER_LOCAL_RE.test(local)) return null;
  if (PLACEHOLDER_DOMAIN_RE.test(host)) return null;

  // Skip third-party SaaS / infra emails unless they belong to the target business itself
  const cleanSiteRoot = siteDomain ? getRootDomain(siteDomain) : "";
  const hostRoot = getRootDomain(host);
  const isOwnDomain = Boolean(cleanSiteRoot && hostRoot === cleanSiteRoot);
  if (!isOwnDomain) {
    if (
      THIRD_PARTY_SAAS_DOMAINS.has(host) ||
      THIRD_PARTY_SAAS_DOMAINS.has(hostRoot) ||
      host.includes("wixpress") ||
      host.includes("sentry")
    ) {
      return null;
    }
  }

  return email;
}

export function countEmails(email?: string): number {
  if (!email) return 0;
  return [...new Set(email.split(/[\n,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))].length;
}

export function countPhones(phone?: string): number {
  if (!phone) return 0;
  return [...new Set(phone.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))].length;
}

export function countSocials(lead: Pick<Lead, "social" | "socialLinks">): number {
  if (lead.socialLinks) {
    const k = Object.values(lead.socialLinks).filter(Boolean).length;
    if (k > 0) return k;
  }
  if (!lead.social) return 0;
  return [...new Set(lead.social.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))].length;
}

export function cleanPhone(raw: string): string | null {
  let decoded = decodeHtmlEntities(raw);
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep original
  }
  const cleaned = decoded
    .replace(/^tel:/i, "")
    .split("?")[0]
    .replace(/\s+/g, " ")
    .trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  if (/^(\d)\1{6,}$/.test(digits)) return null;
  if (/^(1234567|0123456|9876543)/.test(digits)) return null;
  if (digits.length === 13 && digits.startsWith("17")) return null; // Unix ms timestamp
  return cleaned;
}

const SKIP_SOCIAL_PATH_RE =
  /\/(share|sharer|intent|dialog|plugins|embed|home|login|signup|policies|privacy|terms|help)(\/|$|\?)/i;

function stripTrackingParams(url: URL): string {
  const keep = new URLSearchParams();
  if (url.hostname.includes("facebook.com") && url.searchParams.has("id")) {
    keep.set("id", url.searchParams.get("id") || "");
  }
  url.search = keep.toString();
  url.hash = "";
  return url.toString().replace(/\/+$/, "");
}

export type SocialPlatform = keyof SocialLinks;

export function classifySocialUrl(raw: string): { platform: SocialPlatform; url: string } | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed.replace(/^http:\/\//i, "https://"));
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
  const path = parsed.pathname || "/";
  if (path === "/" || path.length < 2 || SKIP_SOCIAL_PATH_RE.test(path)) {
    return null;
  }
  const normalized = stripTrackingParams(parsed);
  if (host === "instagram.com") return { platform: "instagram", url: normalized };
  if (host === "facebook.com" || host === "fb.com") return { platform: "facebook", url: normalized };
  if (host === "linkedin.com" || host.endsWith(".linkedin.com"))
    return { platform: "linkedin", url: normalized };
  if (host === "x.com" || host === "twitter.com") return { platform: "x", url: normalized };
  if (host === "youtube.com" || host === "youtu.be") return { platform: "youtube", url: normalized };
  if (host === "tiktok.com") return { platform: "tiktok", url: normalized };
  if (host === "pinterest.com" || host.endsWith(".pinterest.com"))
    return { platform: "pinterest", url: normalized };
  if (host === "threads.net" || host === "wa.me" || host === "api.whatsapp.com")
    return { platform: "other", url: normalized };
  return null;
}

export function parseSocialLinks(
  rawSocial?: string,
  existing?: SocialLinks,
): SocialLinks {
  const out: SocialLinks = { ...(existing || {}) };
  if (!rawSocial) return out;
  const parts = rawSocial
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const classified = classifySocialUrl(part);
    if (!classified) continue;
    const prev = out[classified.platform];
    if (!prev) {
      out[classified.platform] = classified.url;
    } else if (!prev.split(", ").includes(classified.url)) {
      out[classified.platform] = `${prev}, ${classified.url}`;
    }
  }
  return out;
}

function collectJsonLdSignals(
  value: unknown,
  siteDomain: string | undefined,
  emails: Set<string>,
  phones: Set<string>,
  socials: Map<SocialPlatform, Set<string>>,
) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonLdSignals(item, siteDomain, emails, phones, socials);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.email === "string") {
    const e = cleanEmail(obj.email, siteDomain);
    if (e) emails.add(e);
  }
  if (typeof obj.telephone === "string") {
    const p = cleanPhone(obj.telephone);
    if (p) phones.add(p);
  }
  if (obj.sameAs) {
    const list = Array.isArray(obj.sameAs) ? obj.sameAs : [obj.sameAs];
    for (const item of list) {
      if (typeof item === "string") {
        const s = classifySocialUrl(item);
        if (s) {
          if (!socials.has(s.platform)) socials.set(s.platform, new Set());
          socials.get(s.platform)!.add(s.url);
        }
      }
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (
      k === "contactPoint" ||
      k === "@graph" ||
      k === "organization" ||
      k === "publisher" ||
      k === "author" ||
      k === "mainEntity"
    ) {
      collectJsonLdSignals(v, siteDomain, emails, phones, socials);
    }
  }
}

function rankEmail(email: string, siteDomain?: string): number {
  const [local, host] = email.split("@");
  const cleanSiteRoot = siteDomain ? getRootDomain(siteDomain) : "";
  const isOwn = Boolean(cleanSiteRoot && getRootDomain(host) === cleanSiteRoot);
  let score = isOwn ? 100 : 10;
  if (/^(info|hello|support|sales|contact|help|care|service|orders|enquiries|inquiries|shop|team|hi|hey|customerservice|customer-service|clientservices)$/i.test(local)) {
    score += 50;
  } else if (/^(wholesale|business|office|partners|partnerships|studio|concierge|welcome)$/i.test(local)) {
    score += 25;
  } else if (/^(press|brand|pr|media|collab|collabs|influencers|marketing)$/i.test(local)) {
    score += 5;
  } else if (/^(privacy|legal|dpo|gdpr|compliance|copyright|dmca|careers?|jobs?|terms|security)$/i.test(local)) {
    score -= 40;
  }
  return score;
}

const NON_VISIBLE_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "svg",
  "template",
]);

const SPACED_TAGS = new Set([
  "br",
  "a",
  "p",
  "div",
  "span",
  "li",
  "td",
  "th",
  "tr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "em",
  "b",
  "i",
  "small",
  "label",
  "button",
  "section",
  "article",
  "header",
  "footer",
  "nav",
  "ul",
  "ol",
  "dt",
  "dd",
  "figcaption",
]);

const MAX_VISIBLE_TEXT_CHARS = 220_000;

export type ContactAccumulator = {
  emails: Set<string>;
  phones: Set<string>;
  socials: Map<SocialPlatform, Set<string>>;
  siteDomain?: string;
};

export function createContactAccumulator(siteDomain?: string): ContactAccumulator {
  return {
    emails: new Set<string>(),
    phones: new Set<string>(),
    socials: new Map<SocialPlatform, Set<string>>(),
    siteDomain,
  };
}

/**
 * Zero-DOM streaming HTML contact extractor using htmlparser2.
 * Replaces two full Cheerio DOM builds per page (~5-10x HTML RAM each) with a
 * single linear pass so 512MB containers stay well below memory limits.
 */
export function feedHtmlIntoContacts(html: string, acc: ContactAccumulator): void {
  if (!html) return;

  const { emails, phones, socials, siteDomain } = acc;

  const addEmail = (raw: string) => {
    const e = cleanEmail(raw, siteDomain);
    if (e) emails.add(e);
  };

  const addSocial = (raw: string) => {
    const s = classifySocialUrl(raw);
    if (!s) return;
    if (!socials.has(s.platform)) socials.set(s.platform, new Set());
    socials.get(s.platform)!.add(s.url);
  };

  let suppressDepth = 0;
  let inJsonLd = false;
  let jsonLdParts: string[] = [];
  const textParts: string[] = [];
  let textLen = 0;

  const pushText = (chunk: string) => {
    if (textLen >= MAX_VISIBLE_TEXT_CHARS) return;
    const remaining = MAX_VISIBLE_TEXT_CHARS - textLen;
    const slice = chunk.length > remaining ? chunk.slice(0, remaining) : chunk;
    textParts.push(slice);
    textLen += slice.length;
  };

  const parser = new Parser({
    onopentag(name, attribs) {
      if (attribs["data-cfemail"]) {
        const decoded = decodeCloudflareEmail(attribs["data-cfemail"]);
        if (decoded) addEmail(decoded);
      }

      if (name === "a" && attribs.href) {
        const href = attribs.href.trim();
        if (/^mailto:/i.test(href)) {
          addEmail(href);
        } else if (/^tel:/i.test(href)) {
          const p = cleanPhone(href);
          if (p) phones.add(p);
        } else if (/\/cdn-cgi\/l\/email-protection#/i.test(href)) {
          const hex = href.split("#")[1];
          if (hex) {
            const decoded = decodeCloudflareEmail(hex);
            if (decoded) addEmail(decoded);
          }
        } else if (/^https?:\/\//i.test(href)) {
          addSocial(href);
        }
      }

      if (
        name === "script" &&
        attribs.type?.toLowerCase().includes("application/ld+json")
      ) {
        inJsonLd = true;
        jsonLdParts = [];
      }

      if (NON_VISIBLE_TAGS.has(name)) {
        suppressDepth += 1;
      } else if (suppressDepth === 0 && SPACED_TAGS.has(name)) {
        pushText(" ");
      }
    },
    ontext(text) {
      if (inJsonLd) {
        jsonLdParts.push(text);
        return;
      }
      if (suppressDepth === 0) {
        pushText(text);
      }
    },
    onclosetag(name) {
      if (name === "script" && inJsonLd) {
        inJsonLd = false;
        const rawJson = jsonLdParts.join("").trim();
        jsonLdParts = [];
        if (rawJson && rawJson.length <= 200_000) {
          try {
            collectJsonLdSignals(
              JSON.parse(rawJson),
              siteDomain,
              emails,
              phones,
              socials,
            );
          } catch {
            // Ignore invalid JSON-LD blocks
          }
        }
      }

      if (NON_VISIBLE_TAGS.has(name) && suppressDepth > 0) {
        suppressDepth -= 1;
      } else if (suppressDepth === 0 && SPACED_TAGS.has(name)) {
        pushText(" ");
      }
    },
  });

  parser.write(html);
  parser.end();

  // Inline mailto: references inside scripts/meta
  const inlineMailto = html.match(
    /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,14})/gi,
  );
  if (inlineMailto) {
    for (const m of inlineMailto.slice(0, 15)) addEmail(m);
  }

  // Visible text email & phone extraction (already space-separated across tags)
  const rawText = decodeHtmlEntities(textParts.join("")).replace(/\s+/g, " ");
  textParts.length = 0;

  const gluedPairs = rawText.match(
    /(\+?\d[\d\s().-]{7,18})(?=[a-zA-Z][a-zA-Z0-9._%+-]*@)/g,
  );
  if (gluedPairs) {
    for (const gp of gluedPairs.slice(0, 10)) {
      const p = cleanPhone(gp);
      if (p) phones.add(p);
    }
  }

  const emailMatches = rawText.match(
    /[a-zA-Z][a-zA-Z0-9._%+-]*@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,14}/g,
  );
  if (emailMatches) {
    for (const m of emailMatches.slice(0, 40)) addEmail(m);
  }

  const obfMatches = rawText.match(
    /[a-zA-Z0-9._%+-]+\s*(?:\[at\]|\(at\))\s*[a-zA-Z0-9.-]+\s*(?:\[dot\]|\(dot\)|\.)\s*[a-zA-Z]{2,14}/gi,
  );
  if (obfMatches) {
    for (const m of obfMatches.slice(0, 10)) {
      const normalized = m
        .replace(/\s*(?:\[at\]|\(at\))\s*/gi, "@")
        .replace(/\s*(?:\[dot\]|\(dot\))\s*/gi, ".");
      addEmail(normalized);
    }
  }
}

export function finalizeContacts(acc: ContactAccumulator): {
  emails: string[];
  phones: string[];
  socialLinks: SocialLinks;
  allSocials: string[];
} {
  const { emails, phones, socials, siteDomain } = acc;

  const rankedEmails = [...emails]
    .sort((a, b) => rankEmail(b, siteDomain) - rankEmail(a, siteDomain))
    .slice(0, 6);

  const socialLinks: SocialLinks = {};
  const allSocials: string[] = [];
  const order: SocialPlatform[] = [
    "instagram",
    "facebook",
    "linkedin",
    "x",
    "youtube",
    "tiktok",
    "pinterest",
    "other",
  ];
  for (const platform of order) {
    const vals = socials.get(platform);
    if (vals && vals.size > 0) {
      const list = [...vals].slice(0, 2);
      socialLinks[platform] = list.join(", ");
      allSocials.push(...list);
    }
  }

  const seenPhoneKeys = new Set<string>();
  const dedupedPhones: string[] = [];
  for (const ph of phones) {
    const digits = ph.replace(/\(0\)/g, "").replace(/\D/g, "");
    const key =
      digits.startsWith("44") && digits.length >= 11
        ? digits.slice(2)
        : digits.startsWith("0") && digits.length >= 10
          ? digits.slice(1)
          : digits.startsWith("1") && digits.length === 11
            ? digits.slice(1)
            : digits;
    if (!seenPhoneKeys.has(key)) {
      seenPhoneKeys.add(key);
      dedupedPhones.push(ph);
    }
  }

  return {
    emails: rankedEmails,
    phones: dedupedPhones.slice(0, 5),
    socialLinks,
    allSocials: [...new Set(allSocials)].slice(0, 14),
  };
}

export function extractContactsFromPages(
  pages: string[],
  siteDomain?: string,
): {
  emails: string[];
  phones: string[];
  socialLinks: SocialLinks;
  allSocials: string[];
} {
  const acc = createContactAccumulator(siteDomain);
  for (const html of pages) {
    if (html) feedHtmlIntoContacts(html, acc);
  }
  return finalizeContacts(acc);
}
