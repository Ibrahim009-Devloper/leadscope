import { load } from "cheerio";
import type { Lead, SocialLinks } from "@/model";

const aliases: Record<string, string> = {
  skincare: "cosmetics|beauty|skincare",
  roofing: "roofer|roofing",
  pet: "pet",
  clothing: "clothes|fashion",
  coffee: "coffee|cafe",
  dental: "dentist|dental",
  florists: "florist",
  shoes: "shoes",
  restaurants: "restaurant",
  bakery: "bakery",
  fitness: "fitness|gym",
  law: "lawyer",
  real: "estate_agent",
  furniture: "furniture",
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
  "businesses",
]);

export function keywords(q: string): string[] {
  return (
    q
      .toLowerCase()
      .match(/[\p{L}0-9]+/gu)
      ?.filter((s) => !STOP_WORDS.has(s))
      .map((s) => aliases[s] || s.replace(/s$/, "")) || []
  );
}

export function matches(q: string, l: Lead, tags: string): boolean {
  const text = `${l.proof || ""} ${l.name} ${tags} ${l.platform}`.toLowerCase();
  return (
    keywords(q).every((s) => s.split("|").some((w) => text.includes(w))) &&
    (!/shopify|woocommerce/i.test(q) ||
      (q.toLowerCase().includes(l.platform.toLowerCase()) &&
        /shopify|woocommerce/i.test(l.platform))) &&
    (!/e-?commerce|online store/i.test(q) || !!l.checks?.includes("Storefront"))
  );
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

const INVALID_TLDS = new Set([
  "xxx",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "ico",
  "avif",
  "css",
  "js",
  "mjs",
  "cjs",
  "ts",
  "json",
  "xml",
  "map",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "pdf",
  "zip",
  "mp4",
  "mp3",
  "wav",
  "mov",
  "local",
  "internal",
  "invalid",
  "test",
  "localhost",
]);

const PLACEHOLDER_LOCAL_RE =
  /^(no[-_.]?reply|noreply|donotreply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|bounce|postmaster|sentry|xxx+|test|testing|demo|sample|placeholder|example|your[-_.]?email|your[-_.]?name|email|name|user|username|someone|john\.?doe|jane\.?doe|firstname|lastname|abc|foo|bar|admin\.?test)$/i;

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
    .replace(/^mailto:/i, "")
    .split("?")[0]
    .split("#")[0]
    .trim()
    .toLowerCase();

  // Strip escaped prefix artifacts like "u003einfo@foo.com", "20info@foo.com", "3einfo@foo.com"
  email = email.replace(/^(u003[ce]|u002[027]|x20|x3[ce]|20|3e|3c|0a|0d)/i, "");
  email = email.replace(/^[<("'\[\\\/\s:;,]+|[>)"'\]\\\/\s:;,!.]+$/g, "");
  // Strip accidental trailing punctuation or "mailto:" glued before email
  const embedded = email.match(/[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,14}/i);
  if (!embedded) return null;
  email = embedded[0].toLowerCase();

  if (email.length < 6 || email.length > 100) return null;
  const atIdx = email.indexOf("@");
  const local = email.slice(0, atIdx);
  const host = email.slice(atIdx + 1);
  if (!local || !host || local.includes("..") || host.includes("..")) return null;
  if (/^\d+$/.test(local) || local.length > 48) return null;

  // Reject image retina / asset patterns like icon@2x.png or lib@1.2.3
  if (/^\d+x(\.|$)/.test(host) || /^v?\d+\.\d+/.test(host)) return null;

  const tld = host.split(".").pop() || "";
  if (tld.length < 2 || tld.length > 14 || INVALID_TLDS.has(tld)) return null;

  // Reject hex/hash-like local parts (e.g. Sentry / tracking IDs)
  if (/^[0-9a-f]{16,}$/i.test(local)) return null;
  if (PLACEHOLDER_LOCAL_RE.test(local)) return null;
  if (PLACEHOLDER_DOMAIN_RE.test(host)) return null;

  // Skip third-party SaaS / infra emails unless they belong to the target business itself
  const cleanSite = siteDomain?.toLowerCase().replace(/^www\./, "");
  const isOwnDomain =
    cleanSite && (host === cleanSite || host.endsWith(`.${cleanSite}`));
  if (!isOwnDomain) {
    const parts = host.split(".");
    const rootDomain = parts.slice(-2).join(".");
    if (
      THIRD_PARTY_SAAS_DOMAINS.has(host) ||
      THIRD_PARTY_SAAS_DOMAINS.has(rootDomain) ||
      host.includes("wixpress") ||
      host.includes("sentry")
    ) {
      return null;
    }
  }

  return email;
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
  const cleanSite = siteDomain?.toLowerCase().replace(/^www\./, "") || "";
  const isOwn = cleanSite && (host === cleanSite || host.endsWith(`.${cleanSite}`));
  let score = isOwn ? 100 : 10;
  if (/^(hello|info|contact|support|help|sales|care|enquiries|inquiries|team|orders|hello\.)/i.test(local)) {
    score += 30;
  }
  if (/^(press|media|pr|wholesale|business|office|hi|hey)/i.test(local)) {
    score += 20;
  }
  if (/^(privacy|legal|dpo|gdpr|compliance|abuse)/i.test(local)) {
    score -= 25;
  }
  return score;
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
  const emails = new Set<string>();
  const phones = new Set<string>();
  const socials = new Map<SocialPlatform, Set<string>>();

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

  for (const html of pages) {
    if (!html) continue;
    const $ = load(html);

    // 1. Cloudflare email obfuscation (<a data-cfemail="..."> or <span class="__cf_email__" data-cfemail="...">)
    $("[data-cfemail]").each((_, el) => {
      const hex = $(el).attr("data-cfemail");
      if (hex) {
        const decoded = decodeCloudflareEmail(hex);
        if (decoded) addEmail(decoded);
      }
    });

    // 2. Anchor href links (mailto, tel, Cloudflare email-protection path, social profiles)
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href")?.trim();
      if (!href) return;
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
    });

    // 3. JSON-LD structured data (sameAs, email, telephone, contactPoint)
    $('script[type="application/ld+json"]').each((_, el) => {
      const text = $(el).text();
      if (!text) return;
      try {
        collectJsonLdSignals(JSON.parse(text), siteDomain, emails, phones, socials);
      } catch {
        // Ignore invalid JSON-LD blocks
      }
    });

    // 4. Inline mailto: references inside scripts/meta
    const inlineMailto = html.match(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,14})/gi);
    if (inlineMailto) {
      for (const m of inlineMailto.slice(0, 15)) addEmail(m);
    }

    // 5. Visible text emails (including simple obfuscations like "hello [at] domain.com")
    $("script, style, noscript, svg, template").remove();
    const rawText = decodeHtmlEntities($.text());
    const emailMatches = rawText.match(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,14}/g,
    );
    if (emailMatches) {
      for (const m of emailMatches.slice(0, 30)) addEmail(m);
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

  return {
    emails: rankedEmails,
    phones: [...phones].slice(0, 5),
    socialLinks,
    allSocials: [...new Set(allSocials)].slice(0, 14),
  };
}
