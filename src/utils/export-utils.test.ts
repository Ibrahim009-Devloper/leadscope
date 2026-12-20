import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCsvContent,
  buildExportRows,
  computeExportSummary,
  sanitizeCsvCell,
  splitSocialColumns,
} from "./export-utils";
import type { Lead } from "../model";

const sampleLead: Lead = {
  domain: "oakandember.co",
  website: "https://oakandember.co",
  name: "Oak & Ember",
  country: "US",
  platform: "Shopify",
  score: 38,
  issues: ["Missing meta descriptions", "No XML sitemap", "Missing H1 tags"],
  critical: 2,
  niche: "Home decor",
  email: "hello@oakandember.co, sales@oakandember.co",
  phone: "+1 555-301-4455",
  social: "https://instagram.com/oakandember, https://facebook.com/oakandember",
  socialLinks: {
    instagram: "https://instagram.com/oakandember",
    linkedin: "https://linkedin.com/company/oakandember",
  },
  tech: "gtag, fbq",
  status: "qualified",
  pages: ["https://oakandember.co/", "https://oakandember.co/contact"],
  checks: ["Region verified", "Storefront"],
  categories: {
    Crawlability: 50,
    "On-page SEO": 33,
    Technical: 75,
    "Structured data": 0,
  },
};

test("splitSocialColumns merges structured and raw links without duplicates", () => {
  const res = splitSocialColumns(sampleLead.social, sampleLead.socialLinks);
  assert.equal(res.instagram, "https://instagram.com/oakandember");
  assert.equal(res.facebook, "https://facebook.com/oakandember");
  assert.equal(res.linkedin, "https://linkedin.com/company/oakandember");
  assert.equal(res.all.split("\n").length, 3);
});

test("buildExportRows and computeExportSummary produce complete executive metrics", () => {
  const rows = buildExportRows([sampleLead]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].businessName, "Oak & Ember");
  assert.equal(rows[0].website, "https://oakandember.co");
  assert.equal(rows[0].country, "United States");
  assert.equal(rows[0].issues.split("\n").length, 3);
  const summary = computeExportSummary(rows);
  assert.equal(summary.total, 1);
  assert.equal(summary.withEmail, 1);
  assert.equal(summary.withPhone, 1);
  assert.equal(summary.withSocials, 1);
  assert.equal(summary.avgScore, 38);
  assert.equal(summary.totalCritical, 2);
});

test("sanitizeCsvCell guards against formula injection", () => {
  assert.equal(sanitizeCsvCell("=SUM(A1:A2)"), `"'=SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell(`Say "hi"`), `"Say ""hi"""`);
  const csv = buildCsvContent(buildExportRows([sampleLead]));
  assert.ok(csv.startsWith("\ufeff"));
  assert.ok(csv.includes("Business Name"));
  assert.ok(csv.includes("Instagram"));
  assert.ok(csv.includes("Oak & Ember"));
});
