export const codes =
  "US CA GB AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO".split(
    " ",
  );

export const country = (code: string) => {
  try {
    return new Intl.DisplayNames("en", { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
};

export const regions = [
  "North America",
  "Europe",
  ...codes.map(country).sort(),
];

export type SocialLinks = {
  instagram?: string;
  facebook?: string;
  linkedin?: string;
  x?: string;
  youtube?: string;
  tiktok?: string;
  pinterest?: string;
  other?: string;
};

export type StoreSize = "small" | "mid" | "large";

export type FindingDetail = {
  title: string;
  severity: "critical" | "warning" | "info";
  category: "Crawlability" | "On-page SEO" | "Technical" | "Structured data";
  url: string;
  measured: string;
  threshold: string;
  family?: "title" | "meta-description" | "h1" | "other";
};

export type Lead = {
  domain: string;
  rootDomain?: string;
  website?: string;
  name: string;
  country: string;
  platform: string;
  score: number | null;
  issues: string[];
  findings?: FindingDetail[];
  critical: number;
  niche: string;
  email?: string;
  phone?: string;
  social?: string;
  socialLinks?: SocialLinks;
  tech?: string;
  status: string;
  storeSize?: StoreSize;
  source?: string;
  logo?: number;
  metrics?: Record<string, number | null>;
  categories?: Record<string, number | null>;
  proof?: string;
  checks?: string[];
  pages?: string[];
  auditedAt?: string;
  proxyUsed?: string;
  failureReason?: string;
};

export type LeadTier = "qualified" | "pitch" | "healthy" | "uncertain" | "unknown";

export function formatTierLabel(status?: string): string {
  switch ((status || "").toLowerCase()) {
    case "qualified":
      return "Qualified";
    case "pitch":
      return "Worth pitching";
    case "healthy":
      return "Healthy";
    case "uncertain":
      return "Uncertain";
    case "unknown":
      return "Failed";
    default:
      return status ? status[0].toUpperCase() + status.slice(1) : "Unknown";
  }
}

export function classifyLeadTier(
  lead: Pick<Lead, "score" | "critical" | "findings" | "issues">,
  threshold: number,
  isStorefront: boolean,
  isRegionOk: boolean,
  isRelevant: boolean,
): LeadTier {
  if (lead.score === null || typeof lead.score !== "number") return "unknown";
  if (!isStorefront || !isRegionOk || !isRelevant) return "uncertain";
  const realFindings = lead.findings
    ? lead.findings.filter((f) => f.severity === "critical" || f.severity === "warning").length
    : lead.issues.length;
  if (lead.score < threshold || lead.critical >= 2) return "qualified";
  if (lead.score <= 75 && realFindings >= 2) return "pitch";
  return "healthy";
}

export type WorkerState = {
  id: number;
  status: "idle" | "working" | "done" | "error";
  domain?: string;
  stage?: string;
  proxyLabel: string;
  completed: number;
  failed: number;
  pagesScanned: number;
};

export type ActivityEvent = {
  ts: string;
  workerId: number;
  domain: string;
  kind: "info" | "success" | "error";
  message: string;
};

export type ProxyStatus =
  | "ready"
  | "testing"
  | "cooldown"
  | "failed"
  | "disabled"
  | "needs_reauth";

export type PublicProxy = {
  id: string;
  host: string;
  port: number;
  protocol: "http:" | "https:";
  usernameMasked: string;
  hasAuth: boolean;
  label: string;
  enabled: boolean;
  status: ProxyStatus;
  outboundIp?: string;
  latencyMs?: number;
  assignedWorker: number | null;
  successCount: number;
  failCount: number;
  consecutiveFailures: number;
  cooldownUntil?: string;
  lastError?: string;
  lastCheckedAt?: string;
  lastUsedAt?: string;
  createdAt: string;
};

export type Job = {
  id: string;
  query: string;
  created: string;
  region: string;
  target: number;
  threshold: number;
  paid: boolean;
  storeSize?: "small-mid" | "small" | "all";
  status: string;
  progress: {
    discovered: number;
    cached: number;
    scraped: number;
    audited: number;
    qualified: number;
    failed: number;
    emailsFound?: number;
    phonesFound?: number;
    socialsFound?: number;
    pagesScanned?: number;
    source?: string;
    startedAt?: string;
    finishedAt?: string;
    workerCount?: number;
    workers?: WorkerState[];
    activity?: ActivityEvent[];
    note?: string;
  };
};

const brands = [
  "Terra & Bloom",
  "Nordic Nest",
  "Barkley Pets",
  "Luma Skin",
  "Oak & Ember",
  "Peak Supply",
  "Moss Studio",
  "Drift Coffee",
  "Wild Roots",
  "Solara Home",
  "Field Goods",
  "Forma Living",
  "Alpine Gear",
  "Root & Clay",
  "Olive Lane",
  "Petal House",
];

const issues = [
  "Missing meta descriptions",
  "No XML sitemap",
  "Missing H1 tags",
  "Slow page speed",
  "Missing alt text",
  "No schema markup",
  "Duplicate title tags",
  "Missing canonical tags",
  "Thin page content",
  "Broken internal links",
];

const platforms = [
  "Shopify",
  "WooCommerce",
  "Shopify",
  "Wix",
  "Squarespace",
  "Shopify",
  "WooCommerce",
  "Magento",
];

const niches = [
  "Plant shop",
  "Home decor",
  "Pet supplies",
  "Skincare",
  "Furniture",
  "Outdoor gear",
  "Design",
  "Coffee",
];

const phonePrefixes: Record<string, string> = {
  US: "+1 (555) ",
  CA: "+1 (416) 555-",
  GB: "+44 20 7946 ",
  DE: "+49 30 5550 ",
  FR: "+33 1 55 50 ",
  NL: "+31 20 555 ",
  ES: "+34 91 555 ",
  IT: "+39 06 5550 ",
};

const techPool = [
  "gtag, googletagmanager",
  "gtag, fbq",
  "googletagmanager, fbq",
  "gtag",
  "gtag, googletagmanager, fbq",
  "fbq",
];

export const samples: Lead[] = Array.from({ length: 128 }, (_, i) => {
  const n = i % 16,
    k = Math.floor(i / 16),
    name =
      brands[n] +
      [
        "",
        " Co",
        " Market",
        " Studio",
        " Goods",
        " Collective",
        " Direct",
        " Shop",
      ][k],
    slug = name.toLowerCase().replace("&", "and").replaceAll(" ", ""),
    domain = slug + ".example",
    countryCode = ["US", "GB", "CA", "DE", "US", "FR", "NL", "GB", "ES", "IT"][
      (i + k) % 10
    ];
  const score =
    i < 8
      ? [12, 16, 18, 21, 23, 24, 25, 26][i]
      : 27 + Math.floor(((i - 8) * 33) / 120);
  const list = Array.from(
    { length: [5, 4, 6, 4, 3, 5, 4][i % 7] },
    (_, j) => issues[(i + j * 3) % 10],
  );
  const num4 = String(1000 + ((i * 73) % 8999));
  const num3 = String(100 + ((i * 37) % 899));
  const prefix = phonePrefixes[countryCode] || "+1 (555) ";
  const phone =
    countryCode === "US"
      ? `${prefix}${num3}-${num4}`
      : countryCode === "CA"
        ? `${prefix}${num4}`
        : `${prefix}${num4}`;
  const socialLinks: SocialLinks = {
    instagram: `https://instagram.com/${slug}.example`,
    facebook: i % 2 === 0 ? `https://facebook.com/${slug}.example` : undefined,
    linkedin:
      i % 3 === 0 ? `https://linkedin.com/company/${slug}.example` : undefined,
    x: i % 4 === 0 ? `https://x.com/${slug}_example` : undefined,
  };
  const social = Object.values(socialLinks)
    .filter((v): v is string => Boolean(v))
    .join(", ");
  const crawlability = Math.min(100, Math.max(20, score + 8));
  const onPage = Math.min(100, Math.max(15, score - 5));
  const technical = Math.min(100, Math.max(25, score + 4));
  const structured = Math.min(100, Math.max(10, score - 10));

  return {
    domain,
    website: `https://${domain}`,
    name,
    logo: n % 8,
    country: countryCode,
    platform: platforms[(n + k) % 8],
    score,
    issues: list,
    critical: Math.min(list.length, 2 + (i % 3)),
    niche: niches[n % 8],
    email: `hello@${domain}`,
    phone,
    social,
    socialLinks,
    tech: techPool[i % techPool.length],
    status: "qualified",
    checks: ["Region verified", "Storefront"],
    pages: [`https://${domain}/`, `https://${domain}/contact`, `https://${domain}/about`],
    categories: {
      Crawlability: crawlability,
      "On-page SEO": onPage,
      Technical: technical,
      "Structured data": structured,
      Performance: null,
    },
  };
});

export const demo: Job = {
  id: "demo",
  query: "Sample workspace",
  region: "All regions",
  created: "",
  target: 128,
  threshold: 60,
  paid: false,
  status: "Completed",
  progress: {
    discovered: 562,
    cached: 48,
    audited: 486,
    scraped: 438,
    qualified: 128,
    failed: 76,
  },
};
