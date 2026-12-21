import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCsvContent,
  buildExportRows,
  computeExportSummary,
  countEmails,
  filterAuditedLeads,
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
  storeSize: "small",
  score: 38,
  issues: ["Missing meta descriptions", "No XML sitemap", "Missing H1 tags"],
  critical: 2,
  niche: "Home decor",
  email: "hello@oakandember.co, sales@oakandember.co, brand@oakandember.compress",
  phone: "+1 555-301-4455, 718-366-3540info@bad.com",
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

const failedLead: Lead = {
  domain: "blocked-store.example",
  name: "Blocked Store",
  country: "US",
  platform: "Unknown",
  score: null,
  issues: ["Audit unavailable"],
  critical: 0,
  niche: "Skincare",
  status: "unknown",
};

test("splitSocialColumns merges structured and raw links without duplicates", () => {
  const res = splitSocialColumns(sampleLead.social, sampleLead.socialLinks);
  assert.equal(res.instagram, "https://instagram.com/oakandember");
  assert.equal(res.facebook, "https://facebook.com/oakandember");
  assert.equal(res.linkedin, "https://linkedin.com/company/oakandember");
  assert.equal(res.all.split("\n").length, 3);
});

test("buildExportRows filters out failed rows by default and strips malformed contacts", () => {
  const filtered = filterAuditedLeads([sampleLead, failedLead], false);
  assert.equal(filtered.auditedCount, 1);
  assert.equal(filtered.excludedFailedCount, 1);

  const rows = buildExportRows([sampleLead, failedLead], false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].businessName, "Oak & Ember");
  assert.equal(rows[0].storeSize, "Small");
  assert.equal(rows[0].email, "hello@oakandember.co\nsales@oakandember.co");
  assert.equal(rows[0].phone, "+1 555-301-4455");
  assert.equal(countEmails([sampleLead]), 2);

  const withFailed = buildExportRows([sampleLead, failedLead], true);
  assert.equal(withFailed.length, 2);
  assert.equal(withFailed[1].status, "Failed (Not audited)");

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
  assert.ok(csv.includes("Store Size"));
  assert.ok(csv.includes("Instagram"));
  assert.ok(csv.includes("Oak & Ember"));
});

test("buildExportRows strips mailtoinfo@ prefixes, dedupes, formats Worth pitching, and preserves failureReason", () => {
  const herbivore: Lead = {
    ...sampleLead,
    domain: "herbivorebotanicals.com",
    name: "Herbivore Botanicals",
    score: 71,
    status: "pitch",
    email: "mailtoinfo@herbivorebotanicals.com, info@herbivorebotanicals.com",
  };
  const timeoutLead: Lead = {
    ...failedLead,
    domain: "tatcha.com",
    name: "Tatcha",
    issues: ["Timed out after retry"],
    failureReason: "Timed out after retry",
  };
  const rows = buildExportRows([herbivore, timeoutLead], true);
  assert.equal(rows[0].email, "info@herbivorebotanicals.com");
  assert.equal(rows[0].status, "Worth pitching");
  assert.equal(rows[1].status, "Failed (Not audited)");
  assert.equal(rows[1].issues, "Timed out after retry");
});

