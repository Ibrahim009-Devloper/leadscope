import { country, formatTierLabel, type Lead, type SocialLinks } from "../model";

export type SocialColumns = {
  instagram: string;
  facebook: string;
  linkedin: string;
  x: string;
  youtube: string;
  tiktok: string;
  pinterest: string;
  all: string;
};

export type ExportRowData = {
  index: number;
  businessName: string;
  website: string;
  domain: string;
  email: string;
  phone: string;
  instagram: string;
  facebook: string;
  linkedin: string;
  x: string;
  youtube: string;
  tiktok: string;
  pinterest: string;
  allSocials: string;
  country: string;
  niche: string;
  platform: string;
  storeSize: string;
  status: string;
  score: number | null;
  critical: number;
  issues: string;
  crawlability: number | null;
  onPageSeo: number | null;
  technical: number | null;
  structuredData: number | null;
  tech: string;
  pages: string;
  checks: string;
  backlinks: number | null;
  referringDomains: number | null;
  domainRank: number | null;
  spamScore: number | null;
};

export const EXPORT_COLUMNS: Array<{
  key: keyof ExportRowData;
  header: string;
  minWidth: number;
  maxWidth: number;
  align?: "left" | "center" | "right";
  wrap?: boolean;
}> = [
  { key: "index", header: "#", minWidth: 6, maxWidth: 8, align: "center" },
  { key: "businessName", header: "Business Name", minWidth: 22, maxWidth: 34, align: "left" },
  { key: "website", header: "Website", minWidth: 26, maxWidth: 38, align: "left" },
  { key: "domain", header: "Domain", minWidth: 22, maxWidth: 32, align: "left" },
  { key: "email", header: "Email(s)", minWidth: 26, maxWidth: 40, align: "left", wrap: true },
  { key: "phone", header: "Phone(s)", minWidth: 19, maxWidth: 30, align: "left", wrap: true },
  { key: "instagram", header: "Instagram", minWidth: 26, maxWidth: 38, align: "left" },
  { key: "facebook", header: "Facebook", minWidth: 26, maxWidth: 38, align: "left" },
  { key: "linkedin", header: "LinkedIn", minWidth: 28, maxWidth: 42, align: "left" },
  { key: "x", header: "X / Twitter", minWidth: 24, maxWidth: 36, align: "left" },
  { key: "youtube", header: "YouTube", minWidth: 24, maxWidth: 36, align: "left" },
  { key: "tiktok", header: "TikTok", minWidth: 24, maxWidth: 36, align: "left" },
  { key: "pinterest", header: "Pinterest", minWidth: 24, maxWidth: 36, align: "left" },
  { key: "allSocials", header: "All Social Links", minWidth: 32, maxWidth: 48, align: "left", wrap: true },
  { key: "country", header: "Country", minWidth: 16, maxWidth: 24, align: "left" },
  { key: "niche", header: "Niche / Keyword", minWidth: 18, maxWidth: 28, align: "left" },
  { key: "platform", header: "Platform", minWidth: 14, maxWidth: 20, align: "center" },
  { key: "storeSize", header: "Store Size", minWidth: 12, maxWidth: 15, align: "center" },
  { key: "status", header: "Status", minWidth: 18, maxWidth: 22, align: "center" },
  { key: "score", header: "SEO Score", minWidth: 12, maxWidth: 14, align: "center" },
  { key: "critical", header: "Critical Issues", minWidth: 14, maxWidth: 16, align: "center" },
  { key: "issues", header: "All SEO Findings", minWidth: 42, maxWidth: 64, align: "left", wrap: true },
  { key: "crawlability", header: "Crawlability", minWidth: 13, maxWidth: 15, align: "center" },
  { key: "onPageSeo", header: "On-Page SEO", minWidth: 13, maxWidth: 15, align: "center" },
  { key: "technical", header: "Technical", minWidth: 12, maxWidth: 14, align: "center" },
  { key: "structuredData", header: "Structured Data", minWidth: 15, maxWidth: 18, align: "center" },
  { key: "tech", header: "Tech & Tracking", minWidth: 22, maxWidth: 32, align: "left", wrap: true },
  { key: "pages", header: "Pages Audited", minWidth: 32, maxWidth: 48, align: "left", wrap: true },
  { key: "checks", header: "Signals", minWidth: 22, maxWidth: 32, align: "left", wrap: true },
  { key: "backlinks", header: "Backlinks", minWidth: 13, maxWidth: 16, align: "right" },
  { key: "referringDomains", header: "Referring Domains", minWidth: 17, maxWidth: 20, align: "right" },
  { key: "domainRank", header: "Domain Rank", minWidth: 13, maxWidth: 16, align: "right" },
  { key: "spamScore", header: "Spam Score", minWidth: 12, maxWidth: 15, align: "right" },
];

const SIMPLE_EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,10}$/i;
const BAD_EMAIL_SUFFIX_RE = /\.(com|org|net|edu|gov)(press|media|shop|store|care|help|info|news|team|all|for|careers?|jobs?|legal|privacy|support|sales|contact|email)$/i;

export function splitCleanEmails(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    let clean = part.trim().toLowerCase();
    clean = clean.replace(/^(?:mailto(?::|%3a)?\s*)+(?=[a-z0-9._%+-]{2,}@)/i, "");
    if (!clean || !SIMPLE_EMAIL_RE.test(clean)) continue;
    if (BAD_EMAIL_SUFFIX_RE.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function phoneDedupeKey(raw: string): string {
  const digits = raw.replace(/\(0\)/g, "").replace(/\D/g, "");
  if (digits.startsWith("44") && digits.length >= 11) return digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 10) return digits.slice(1);
  if (digits.startsWith("1") && digits.length === 11) return digits.slice(1);
  return digits;
}

export function splitCleanPhones(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const clean = part.trim();
    if (!clean || clean.includes("@")) continue;
    const digits = clean.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    const key = phoneDedupeKey(clean);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function countEmails(leads: Pick<Lead, "email">[]): number {
  return leads.reduce((sum, l) => sum + splitCleanEmails(l.email).length, 0);
}

export function countPhones(leads: Pick<Lead, "phone">[]): number {
  return leads.reduce((sum, l) => sum + splitCleanPhones(l.phone).length, 0);
}

export function countSocials(leads: Pick<Lead, "social" | "socialLinks">[]): number {
  return leads.filter((l) => {
    const cols = splitSocialColumns(l.social, l.socialLinks);
    return Boolean(cols.all);
  }).length;
}

export function formatStoreSize(size?: Lead["storeSize"]): string {
  if (size === "small") return "Small";
  if (size === "mid") return "Mid";
  if (size === "large") return "Large";
  return "";
}

export function filterAuditedLeads(
  leads: Lead[],
  includeFailed = false,
): { leads: Lead[]; auditedCount: number; excludedFailedCount: number } {
  const audited = leads.filter((l) => l.score !== null && typeof l.score === "number");
  const excludedFailedCount = leads.length - audited.length;
  return {
    leads: includeFailed ? leads : audited,
    auditedCount: audited.length,
    excludedFailedCount: includeFailed ? 0 : excludedFailedCount,
  };
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  return '"' + str.replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"', '""') + '"';
}

export function formatWebsiteUrl(lead: Lead): string {
  if (lead.website && /^https?:\/\//i.test(lead.website)) {
    return lead.website.trim();
  }
  const clean = lead.domain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return clean ? `https://${clean}` : "";
}

export function splitSocialColumns(
  rawSocial?: string,
  structured?: SocialLinks,
): SocialColumns {
  const buckets: Record<keyof SocialLinks, string[]> = {
    instagram: [],
    facebook: [],
    linkedin: [],
    x: [],
    youtube: [],
    tiktok: [],
    pinterest: [],
    other: [],
  };

  const pushUnique = (platform: keyof SocialLinks, url: string) => {
    const clean = url.trim().replace(/\/+$/, "");
    if (!clean || !/^https?:\/\//i.test(clean)) return;
    if (!buckets[platform].includes(clean)) buckets[platform].push(clean);
  };

  if (structured) {
    for (const key of Object.keys(buckets) as Array<keyof SocialLinks>) {
      const val = structured[key];
      if (!val) continue;
      for (const part of val.split(/,\s*/)) pushUnique(key, part);
    }
  }

  if (rawSocial) {
    for (const raw of rawSocial.split(/[\s,;]+/)) {
      const url = raw.trim();
      if (!/^https?:\/\//i.test(url)) continue;
      let host = "";
      try {
        host = new URL(url).hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
      } catch {
        continue;
      }
      if (host === "instagram.com") pushUnique("instagram", url);
      else if (host === "facebook.com" || host === "fb.com") pushUnique("facebook", url);
      else if (host === "linkedin.com" || host.endsWith(".linkedin.com"))
        pushUnique("linkedin", url);
      else if (host === "x.com" || host === "twitter.com") pushUnique("x", url);
      else if (host === "youtube.com" || host === "youtu.be") pushUnique("youtube", url);
      else if (host === "tiktok.com") pushUnique("tiktok", url);
      else if (host === "pinterest.com" || host.endsWith(".pinterest.com"))
        pushUnique("pinterest", url);
      else pushUnique("other", url);
    }
  }

  const all = [
    ...buckets.instagram,
    ...buckets.facebook,
    ...buckets.linkedin,
    ...buckets.x,
    ...buckets.youtube,
    ...buckets.tiktok,
    ...buckets.pinterest,
    ...buckets.other,
  ];

  return {
    instagram: buckets.instagram.join("\n"),
    facebook: buckets.facebook.join("\n"),
    linkedin: buckets.linkedin.join("\n"),
    x: buckets.x.join("\n"),
    youtube: buckets.youtube.join("\n"),
    tiktok: buckets.tiktok.join("\n"),
    pinterest: buckets.pinterest.join("\n"),
    all: all.join("\n"),
  };
}

export function buildExportRows(leads: Lead[], includeFailed = false): ExportRowData[] {
  const { leads: selected } = filterAuditedLeads(leads, includeFailed);
  return selected.map((l, idx) => {
    const socials = splitSocialColumns(l.social, l.socialLinks);
    const isAudited = l.score !== null && typeof l.score === "number";
    const statusLabel = !isAudited
      ? "Failed (Not audited)"
      : formatTierLabel(l.status);
    const findingLines =
      l.findings && l.findings.length > 0
        ? l.findings.map(
            (f) => `[${f.category}] ${f.title} (${f.url} | ${f.measured}, target: ${f.threshold})`,
          )
        : l.issues || [];

    return {
      index: idx + 1,
      businessName: l.name || l.domain,
      website: formatWebsiteUrl(l),
      domain: l.domain,
      email: splitCleanEmails(l.email).join("\n"),
      phone: splitCleanPhones(l.phone).join("\n"),
      instagram: socials.instagram,
      facebook: socials.facebook,
      linkedin: socials.linkedin,
      x: socials.x,
      youtube: socials.youtube,
      tiktok: socials.tiktok,
      pinterest: socials.pinterest,
      allSocials: socials.all,
      country: country(l.country),
      niche: l.niche || "",
      platform: l.platform || "N/A",
      storeSize: formatStoreSize(l.storeSize) || "Mid",
      status: statusLabel,
      score: isAudited ? l.score : null,
      critical: isAudited ? l.critical ?? 0 : 0,
      issues: isAudited
        ? findingLines.join("\n")
        : l.failureReason || l.issues?.[0] || "Audit failed or timed out",
      crawlability: l.categories?.Crawlability ?? null,
      onPageSeo: l.categories?.["On-page SEO"] ?? null,
      technical: l.categories?.Technical ?? null,
      structuredData: l.categories?.["Structured data"] ?? null,
      tech: l.tech || "",
      pages: (l.pages || []).join("\n"),
      checks: (l.checks || []).join(", "),
      backlinks: l.metrics?.Backlinks ?? null,
      referringDomains: l.metrics?.["Referring domains"] ?? null,
      domainRank: l.metrics?.["Domain rank"] ?? null,
      spamScore: l.metrics?.["Spam score"] ?? null,
    };
  });
}

export function computeExportSummary(rows: ExportRowData[]) {
  const total = rows.length;
  const withEmail = rows.filter((r) => Boolean(r.email)).length;
  const withPhone = rows.filter((r) => Boolean(r.phone)).length;
  const withSocials = rows.filter((r) => Boolean(r.allSocials)).length;
  const withBothContact = rows.filter((r) => Boolean(r.email) && Boolean(r.phone)).length;
  const scored = rows.filter((r): r is ExportRowData & { score: number } => r.score !== null);
  const avgScore = scored.length
    ? Number((scored.reduce((sum, r) => sum + r.score, 0) / scored.length).toFixed(1))
    : null;
  const totalCritical = rows.reduce((sum, r) => sum + r.critical, 0);

  const countBy = (getter: (r: ExportRowData) => string) => {
    const map = new Map<string, number>();
    for (const row of rows) {
      const key = getter(row) || "Unknown";
      map.set(key, (map.get(key) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  return {
    total,
    withEmail,
    withPhone,
    withSocials,
    withBothContact,
    avgScore,
    totalCritical,
    byCountry: countBy((r) => r.country),
    byPlatform: countBy((r) => r.platform),
    byStatus: countBy((r) => r.status),
  };
}

export function estimateRowHeight(row: ExportRowData): number {
  let maxLines = 1;
  const candidates = [
    row.email,
    row.phone,
    row.allSocials,
    row.issues,
    row.pages,
    row.tech,
  ];
  for (const val of candidates) {
    if (!val) continue;
    const explicitLines = val.split("\n").length;
    const wrappedLines = Math.ceil(val.length / 48);
    maxLines = Math.max(maxLines, explicitLines, Math.min(wrappedLines, 8));
  }
  return Math.max(24, Math.min(150, maxLines * 15 + 10));
}

export function buildCsvContent(rows: ExportRowData[]): string {
  const headerLine = EXPORT_COLUMNS.map((c) => sanitizeCsvCell(c.header)).join(",");
  const dataLines = rows.map((row) =>
    EXPORT_COLUMNS.map((col) => {
      const val = row[col.key];
      return sanitizeCsvCell(val === null || val === undefined ? "" : String(val).replace(/\n/g, "; "));
    }).join(","),
  );
  return "\ufeff" + [headerLine, ...dataLines].join("\r\n");
}
