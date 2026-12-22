import type { FindingDetail } from "@/model";

export type SeoScoreInput = {
  homeUrl: string;
  origin: string;
  sitemapUrl: string;
  robotsStatus: number;
  robotsText: string;
  sitemapStatus: number | null;
  sitemapHtml: string | null;
  canonical: string | null;
  robotsMeta: string | null;
  xRobotsTag: string | null;
  redirects: number;
  title: string;
  metaDescription: string;
  h1Count: number;
  headingOrder: number[];
  totalImages: number;
  missingAltCount: number;
  wordCount: number;
  mixedContent: boolean;
  hasViewport: boolean;
  hasStructuredData: boolean;
  ogTitle: string | null;
  ogImage: string | null;
  responseMs: number;
};

export type SeoScoreOutput = {
  score: number;
  categories: {
    Crawlability: number;
    "On-page SEO": number;
    Technical: number;
    "Structured data": number;
    Performance: null;
  };
  findings: FindingDetail[];
  issues: string[];
  critical: number;
};

export function formatFindingLine(f: FindingDetail): string {
  return `${f.title} [${f.category}] (${f.url} | ${f.measured}, target: ${f.threshold})`;
}

function pct(...arr: (boolean | null)[]): number {
  const vals = arr.filter((x): x is boolean => x !== null);
  if (!vals.length) return 100;
  return Math.round((100 * vals.filter(Boolean).length) / vals.length);
}

/**
 * Deterministic SEO score and mutually exclusive finding builder.
 *
 * All scored checks depend strictly on site HTML, HTTP headers, robots.txt,
 * and sitemap.xml—never on volatile single-request network latency or
 * variable-depth contact subpage crawls—so repeat audits of an unchanged
 * store always return the exact same score, category sub-scores, and tier.
 */
export function computeDeterministicSeoScore(input: SeoScoreInput): SeoScoreOutput {
  const findings: FindingDetail[] = [];
  const addFinding = (f: FindingDetail) => findings.push(f);

  const hasValidRobots =
    input.robotsStatus === 200 && /user-agent:/i.test(input.robotsText);
  const robotsDeclaresSitemap = /^\s*sitemap:\s*https?:\/\/\S+/im.test(
    input.robotsText,
  );
  const sitemapChecked =
    input.sitemapStatus !== null && [200, 404, 410].includes(input.sitemapStatus);
  const hasValidSitemap: boolean | null = sitemapChecked
    ? /<(urlset|sitemapindex)/i.test(input.sitemapHtml || "")
    : robotsDeclaresSitemap
      ? true
      : null;
  const hasCanonical = Boolean(input.canonical && input.canonical.trim());
  const isNoindex = Boolean(
    input.robotsMeta?.toLowerCase().includes("noindex") ||
      (input.xRobotsTag || "").toLowerCase().includes("noindex"),
  );
  // Allow apex -> www plus optional regional/locale hop; flag genuine 3+ hop chains
  const redirectOk = input.redirects < 3;

  if (!hasValidRobots) {
    addFinding({
      title: "Missing or invalid robots.txt",
      severity: "warning",
      category: "Crawlability",
      url: new URL("/robots.txt", input.origin).href,
      measured: `HTTP ${input.robotsStatus}`,
      threshold: "HTTP 200 with User-agent directive",
    });
  }
  if (hasValidSitemap === false) {
    addFinding({
      title: "No XML sitemap",
      severity: "warning",
      category: "Crawlability",
      url: input.sitemapUrl,
      measured: `HTTP ${input.sitemapStatus}`,
      threshold: "Valid XML urlset or sitemapindex",
    });
  }
  if (!hasCanonical) {
    addFinding({
      title: "Missing canonical tag",
      severity: "warning",
      category: "Crawlability",
      url: input.homeUrl,
      measured: "0 canonical tags",
      threshold: "1 self-referencing rel=canonical",
    });
  }
  if (isNoindex) {
    addFinding({
      title: "Homepage marked noindex",
      severity: "critical",
      category: "Crawlability",
      url: input.homeUrl,
      measured: input.robotsMeta || input.xRobotsTag || "noindex",
      threshold: "Indexable (no noindex directive)",
    });
  }
  if (!redirectOk) {
    addFinding({
      title: "Redirect chain on homepage",
      severity: "warning",
      category: "Crawlability",
      url: input.homeUrl,
      measured: `${input.redirects} redirects`,
      threshold: "0-2 redirects",
    });
  }

  // Mutually exclusive On-page SEO checks
  const titleLen = input.title.trim().length;
  let titleOk = true;
  if (titleLen === 0) {
    titleOk = false;
    addFinding({
      title: "Missing title tag",
      severity: "critical",
      category: "On-page SEO",
      url: input.homeUrl,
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
      url: input.homeUrl,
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
      url: input.homeUrl,
      measured: `${titleLen} chars`,
      threshold: "10-60 chars",
      family: "title",
    });
  }

  const descLen = input.metaDescription.trim().length;
  let descOk = true;
  if (descLen === 0) {
    descOk = false;
    addFinding({
      title: "Missing meta description",
      severity: "warning",
      category: "On-page SEO",
      url: input.homeUrl,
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
      url: input.homeUrl,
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
      url: input.homeUrl,
      measured: `${descLen} chars`,
      threshold: "70-160 chars",
      family: "meta-description",
    });
  }

  let h1Ok = true;
  if (input.h1Count === 0) {
    h1Ok = false;
    addFinding({
      title: "Missing H1 tag",
      severity: "warning",
      category: "On-page SEO",
      url: input.homeUrl,
      measured: "0 H1 tags",
      threshold: "1 H1 tag",
      family: "h1",
    });
  } else if (input.h1Count > 1) {
    h1Ok = false;
    addFinding({
      title: "Multiple H1 tags",
      severity: "warning",
      category: "On-page SEO",
      url: input.homeUrl,
      measured: `${input.h1Count} H1 tags`,
      threshold: "1 H1 tag",
      family: "h1",
    });
  }

  const hasHeadingSkip = input.headingOrder.some(
    (lvl, i) => i > 0 && lvl > input.headingOrder[i - 1] + 1,
  );
  if (hasHeadingSkip) {
    addFinding({
      title: "Heading level skip",
      severity: "info",
      category: "On-page SEO",
      url: input.homeUrl,
      measured: input.headingOrder
        .slice(0, 8)
        .map((n) => `H${n}`)
        .join(" > "),
      threshold: "Sequential levels (H1 > H2 > H3)",
    });
  }

  const altOk = input.missingAltCount === 0;
  if (!altOk) {
    addFinding({
      title: "Images missing alt text",
      severity: input.missingAltCount >= 5 ? "critical" : "warning",
      category: "On-page SEO",
      url: input.homeUrl,
      measured: `${input.missingAltCount} of ${input.totalImages} images`,
      threshold: "0 missing alt attributes",
    });
  }

  const thinOk = input.wordCount >= 150;
  if (!thinOk) {
    addFinding({
      title: "Thin homepage content",
      severity: "warning",
      category: "On-page SEO",
      url: input.homeUrl,
      measured: `${input.wordCount} words`,
      threshold: "150+ words",
    });
  }

  // Deterministic Technical checks (volatile response latency excluded from score)
  const httpsOk = input.homeUrl.startsWith("https://");
  if (!httpsOk) {
    addFinding({
      title: "Homepage not served over HTTPS",
      severity: "critical",
      category: "Technical",
      url: input.homeUrl,
      measured: "HTTP",
      threshold: "HTTPS required",
    });
  }
  if (input.mixedContent) {
    addFinding({
      title: "Mixed HTTP content",
      severity: "critical",
      category: "Technical",
      url: input.homeUrl,
      measured: "HTTP asset src detected",
      threshold: "HTTPS only",
    });
  }
  if (!input.hasViewport) {
    addFinding({
      title: "Missing mobile viewport meta",
      severity: "critical",
      category: "Technical",
      url: input.homeUrl,
      measured: "No viewport meta tag",
      threshold: "width=device-width, initial-scale=1",
    });
  }

  // Structured data checks
  const hasOg = Boolean(input.ogTitle && input.ogImage);
  if (!input.hasStructuredData) {
    addFinding({
      title: "No JSON-LD schema markup",
      severity: "warning",
      category: "Structured data",
      url: input.homeUrl,
      measured: "0 ld+json scripts",
      threshold: "1+ Organization/Product schema",
    });
  }
  if (!hasOg) {
    addFinding({
      title: "Missing Open Graph tags",
      severity: "info",
      category: "Structured data",
      url: input.homeUrl,
      measured:
        !input.ogTitle && !input.ogImage
          ? "No og:title or og:image"
          : !input.ogTitle
            ? "No og:title"
            : "No og:image",
      threshold: "Both og:title and og:image",
    });
  }

  const categories = {
    Crawlability: pct(
      hasValidRobots,
      hasValidSitemap,
      hasCanonical,
      !isNoindex,
      redirectOk,
    ),
    "On-page SEO": pct(titleOk, descOk, h1Ok, !hasHeadingSkip, altOk, thinOk),
    Technical: pct(httpsOk, !input.mixedContent, input.hasViewport),
    "Structured data": pct(input.hasStructuredData, hasOg),
    Performance: null,
  };

  const score = Math.round(
    (categories.Crawlability * 25 +
      categories["On-page SEO"] * 30 +
      categories.Technical * 25 +
      categories["Structured data"] * 10) /
      90,
  );

  const sevRank = { critical: 0, warning: 1, info: 2 };
  findings.sort((x, y) => sevRank[x.severity] - sevRank[y.severity]);

  return {
    score,
    categories,
    findings,
    issues: findings.map(formatFindingLine),
    critical: findings.filter((f) => f.severity === "critical").length,
  };
}
