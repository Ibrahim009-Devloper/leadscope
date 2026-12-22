import test from "node:test";
import assert from "node:assert/strict";
import { computeDeterministicSeoScore, type SeoScoreInput } from "./seo-score";
import { classifyLeadTier } from "@/model";

const baseInput: SeoScoreInput = {
  homeUrl: "https://www.glossier.com/",
  origin: "https://www.glossier.com",
  sitemapUrl: "https://www.glossier.com/sitemap.xml",
  robotsStatus: 200,
  robotsText: "User-agent: *\nSitemap: https://www.glossier.com/sitemap.xml",
  sitemapStatus: 200,
  sitemapHtml: "<sitemapindex></sitemapindex>",
  canonical: "https://www.glossier.com/",
  robotsMeta: null,
  xRobotsTag: null,
  redirects: 1,
  title: "Glossier",
  metaDescription: "Skincare first.",
  h1Count: 0,
  headingOrder: [2, 4],
  totalImages: 60,
  missingAltCount: 47,
  wordCount: 320,
  mixedContent: false,
  hasViewport: true,
  hasStructuredData: false,
  ogTitle: "Glossier",
  ogImage: "https://www.glossier.com/og.jpg",
  responseMs: 650,
};

test("repeat runs with wildly different response latency return the exact same score and tier", () => {
  const fastRun = computeDeterministicSeoScore({ ...baseInput, responseMs: 320 });
  const slowRun = computeDeterministicSeoScore({ ...baseInput, responseMs: 4200 });

  assert.equal(fastRun.score, slowRun.score);
  assert.deepEqual(fastRun.categories, slowRun.categories);
  assert.deepEqual(fastRun.findings, slowRun.findings);

  const tierFast = classifyLeadTier(fastRun, 60, true, true, true);
  const tierSlow = classifyLeadTier(slowRun, 60, true, true, true);
  assert.equal(tierFast, tierSlow);
  assert.equal(tierFast, "pitch");
});

test("robots.txt Sitemap directive prevents sitemap timeout from causing score drift", () => {
  const sitemapOk = computeDeterministicSeoScore(baseInput);
  const sitemapTimedOut = computeDeterministicSeoScore({
    ...baseInput,
    sitemapStatus: null,
    sitemapHtml: null,
  });

  assert.equal(sitemapOk.score, sitemapTimedOut.score);
  assert.equal(sitemapOk.categories.Crawlability, sitemapTimedOut.categories.Crawlability);
});

test("formatted finding lines place title before category prefix", () => {
  const result = computeDeterministicSeoScore(baseInput);
  assert.ok(result.issues.length > 0);
  for (const line of result.issues) {
    assert.equal(line.startsWith("["), false, `Line should not start with category bracket: ${line}`);
  }
});

test("mutually exclusive families emit at most one finding per family", () => {
  const result = computeDeterministicSeoScore(baseInput);
  const families = result.findings.map((f) => f.family).filter(Boolean);
  assert.equal(new Set(families).size, families.length);
});
