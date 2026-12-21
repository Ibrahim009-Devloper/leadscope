import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanEmail,
  cleanPhone,
  classifySocialUrl,
  ensureHttpsUrl,
  estimateStoreSize,
  extractContactsFromPages,
  getRootDomain,
  hasEcommerceSignals,
  hasStrongCartSignals,
  isLikelyServiceOnly,
  isValidDomain,
  normalizeDomain,
} from "./crawl-utils";
import { countRealH1Tags } from "./crawl";
import { classifyLeadTier } from "../model";

test("normalizeDomain strips protocol, www, path, query, and port", () => {
  assert.equal(normalizeDomain("https://www.Example.COM:8080/shop?a=1#top"), "example.com");
  assert.equal(isValidDomain("example.com"), true);
  assert.equal(isValidDomain("not a domain"), false);
});

test("ensureHttpsUrl prepends https and rejects invalid hosts", () => {
  assert.equal(ensureHttpsUrl("example.com")?.href, "https://example.com/");
  assert.equal(ensureHttpsUrl("http://shop.example.org/item")?.href, "https://shop.example.org/item");
  assert.equal(ensureHttpsUrl("javascript:alert(1)"), null);
});

test("cleanEmail and cleanPhone filter junk and decode URIs", () => {
  assert.equal(cleanEmail("mailto:Hello%40Brand.co.uk?subject=Hi"), "hello@brand.co.uk");
  assert.equal(cleanEmail("noreply@brand.com"), null);
  assert.equal(cleanEmail("logo@2x.png"), null);
  assert.equal(cleanPhone("tel:+1%20555%20234%205678"), "+1 555 234 5678");
  assert.equal(cleanPhone("11111111"), null);
  assert.equal(cleanPhone("123"), null);
});

test("classifySocialUrl categorizes platforms and ignores share/intent URLs", () => {
  assert.deepEqual(
    classifySocialUrl("https://www.instagram.com/myshop/?utm_source=web"),
    { platform: "instagram", url: "https://www.instagram.com/myshop" },
  );
  assert.deepEqual(
    classifySocialUrl("https://twitter.com/myshop"),
    { platform: "x", url: "https://twitter.com/myshop" },
  );
  assert.equal(
    classifySocialUrl("https://facebook.com/sharer/sharer.php?u=https://a.com"),
    null,
  );
});

test("extractContactsFromPages extracts anchor links, JSON-LD, and visible emails", () => {
  const html = `
    <html>
      <head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            "email": "press@acme-store.co",
            "telephone": "+44 20 7946 0999",
            "sameAs": [
              "https://www.linkedin.com/company/acme-store/",
              "https://www.youtube.com/@acmestore"
            ]
          }
        </script>
      </head>
      <body>
        <a href="mailto:hello@acme-store.co">Email us</a>
        <a href="tel:+15552223333">Call</a>
        <a href="https://instagram.com/acmestore/">IG</a>
        <a href="https://tiktok.com/@acmestore">TikTok</a>
        <p>Support: support@acme-store.co</p>
      </body>
    </html>
  `;
  const result = extractContactsFromPages([html], "acme-store.co");
  assert.deepEqual(result.emails.sort(), [
    "hello@acme-store.co",
    "press@acme-store.co",
    "support@acme-store.co",
  ]);
  assert.deepEqual(result.phones.sort(), ["+15552223333", "+44 20 7946 0999"]);
  assert.equal(result.socialLinks.instagram, "https://instagram.com/acmestore");
  assert.equal(result.socialLinks.linkedin, "https://www.linkedin.com/company/acme-store");
  assert.equal(result.socialLinks.youtube, "https://www.youtube.com/@acmestore");
  assert.equal(result.socialLinks.tiktok, "https://tiktok.com/@acmestore");
  assert.equal(result.allSocials.length, 4);
});

test("cleanEmail blocks placeholder, SaaS noise, asset patterns and strips escaped prefixes", () => {
  assert.equal(cleanEmail("xxx@xxx.xxx", "cosmeticsalacarte.com"), null);
  assert.equal(cleanEmail("support@shopify.com", "mybrand.com"), null);
  assert.equal(cleanEmail("bootstrap@5.3.0", "mybrand.com"), null);
  assert.equal(cleanEmail("u003einfo@mybrand.com", "mybrand.com"), "info@mybrand.com");
  assert.equal(cleanEmail("20info@mybrand.com", "mybrand.com"), "info@mybrand.com");
  assert.equal(cleanEmail("user@domain.com", "mybrand.com"), null);
  assert.equal(cleanEmail("test@mybrand.com", "mybrand.com"), null);
  // Own domain matching SaaS allowed only if siteDomain matches
  assert.equal(cleanEmail("press@shopify.com", "shopify.com"), "press@shopify.com");
});

test("extractContactsFromPages decodes Cloudflare data-cfemail and ranks own-domain outreach emails first", () => {
  const key = 0x3a;
  const target = "hello@acme-skin.co.uk";
  const cfHex =
    key.toString(16).padStart(2, "0") +
    [...target].map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");

  const html = `
    <html>
      <body>
        <p>Write to us at <a href="/cdn-cgi/l/email-protection#${cfHex}"><span class="__cf_email__" data-cfemail="${cfHex}">[email protected]</span></a></p>
        <a href="mailto:privacy@acme-skin.co.uk">Privacy</a>
        <a href="mailto:agency@other-domain.net">Agency</a>
        <p>Ignore xxx@xxx.xxx and support@shopify.com and logo@2x.png</p>
      </body>
    </html>
  `;
  const result = extractContactsFromPages([html], "acme-skin.co.uk");
  assert.equal(result.emails[0], "hello@acme-skin.co.uk");
  assert.equal(result.emails.includes("xxx@xxx.xxx"), false);
  assert.equal(result.emails.includes("support@shopify.com"), false);
  assert.equal(result.emails.includes("logo@2x.png"), false);
  assert.ok(result.emails.indexOf("hello@acme-skin.co.uk") < result.emails.indexOf("privacy@acme-skin.co.uk"));
  assert.ok(result.emails.indexOf("privacy@acme-skin.co.uk") < result.emails.indexOf("agency@other-domain.net"));
});

test("QA regressions: blocks glued DOM emails, splits phone+email, prefers info/support over press/brand", () => {
  assert.equal(cleanEmail("support@gymshark.com.for", "gymshark.com"), null);
  assert.equal(cleanEmail("press@glossier.comcareers", "glossier.com"), null);
  assert.equal(cleanEmail("brand@glossier.compress", "glossier.com"), null);

  const html = `
    <html>
      <body>
        <div><span>718-366-3540</span><span>info@honeycosmetic.com</span><span>All rights reserved</span></div>
        <p>Press: press@honeycosmetic.com</p>
        <p>Brand: brand@honeycosmetic.com</p>
        <p>Careers: careers@honeycosmetic.com</p>
        <p>Broken: <span>support@honeycosmetic.com</span><span>.for</span></p>
        <p>Broken2: brand@honeycosmetic.compress</p>
      </body>
    </html>
  `;
  const result = extractContactsFromPages([html], "honeycosmetic.com");
  assert.equal(result.emails[0], "info@honeycosmetic.com");
  assert.equal(result.emails.includes("careers@honeycosmetic.com"), false);
  assert.equal(result.emails.some((e) => e.includes(".com.for") || e.includes(".compress") || e.includes("718-366")), false);
  assert.ok(result.emails.indexOf("info@honeycosmetic.com") < result.emails.indexOf("press@honeycosmetic.com"));
  assert.ok(result.emails.indexOf("support@honeycosmetic.com") < result.emails.indexOf("brand@honeycosmetic.com"));
  assert.deepEqual(result.phones, ["718-366-3540"]);
});

test("QA regressions: getRootDomain deduplicates subdomains and handles ccTLDs", () => {
  assert.equal(getRootDomain("stores.maccosmetics.com"), "maccosmetics.com");
  assert.equal(getRootDomain("uk.gymshark.com"), "gymshark.com");
  assert.equal(getRootDomain("www.shop.brand.co.uk"), "brand.co.uk");
  assert.equal(estimateStoreSize("gymshark.com"), "large");
});

test("QA regressions: storefront verification rejects service-only med spas", () => {
  const medSpaHtml = `
    <html><body>
      <h1>Nursie Med Spa</h1>
      <p>Book your appointment today for Botox, dermal fillers, IV therapy, and facials.</p>
      <a href="/book-appointment">Book Now</a>
    </body></html>
  `;
  const medSpaStrong = hasStrongCartSignals(medSpaHtml);
  const medSpaOk = hasEcommerceSignals(medSpaHtml, "https://nursie.example/") &&
    !isLikelyServiceOnly("Book your appointment today for Botox, dermal fillers, IV therapy, and facials.", medSpaStrong);
  assert.equal(medSpaOk, false);

  const shopHtml = `
    <html><body>
      <h1>Kora Clothing</h1>
      <a href="/collections/hoodies">Hoodies</a>
      <a href="/products/fleece">Fleece £65</a>
      <button>Add to cart</button>
      <a href="/cart">Cart</a>
    </body></html>
  `;
  const shopStrong = hasStrongCartSignals(shopHtml);
  assert.equal(hasEcommerceSignals(shopHtml, "https://kora.co.uk/") && !isLikelyServiceOnly("Hoodies Fleece £65 Add to cart", shopStrong), true);
});

test("QA regressions: countRealH1Tags detects real H1 while ignoring script/template tags", () => {
  const html = `
    <html>
      <head><script>const x = "<h1>fake</h1>";</script></head>
      <body>
        <template><h1>hidden</h1></template>
        <h1 class="hero-title">Workout Clothes &amp; Gym Clothes</h1>
      </body>
    </html>
  `;
  assert.equal(countRealH1Tags(html), 1);
});

test("QA regressions: strips glued mailto prefixes and deduplicates after cleaning", () => {
  assert.equal(
    cleanEmail("mailtoinfo@herbivorebotanicals.com", "herbivorebotanicals.com"),
    "info@herbivorebotanicals.com",
  );
  assert.equal(
    cleanEmail("mailto%3Ainfo@herbivorebotanicals.com", "herbivorebotanicals.com"),
    "info@herbivorebotanicals.com",
  );
  // Legitimate mailbox named "mailto" is preserved
  assert.equal(cleanEmail("mailto@brand.co", "brand.co"), "mailto@brand.co");

  const html = `
    <html><body>
      <a href="mailto:info@herbivorebotanicals.com">Email</a>
      <p>mailtoinfo@herbivorebotanicals.com</p>
      <p>mailto:info@herbivorebotanicals.com</p>
    </body></html>
  `;
  const result = extractContactsFromPages([html], "herbivorebotanicals.com");
  assert.deepEqual(result.emails, ["info@herbivorebotanicals.com"]);
});

test("QA regressions: classifyLeadTier separates Qualified, Worth pitching, Healthy, Uncertain, and Failed", () => {
  const warningFindings = [
    {
      title: "Missing H1",
      severity: "warning" as const,
      category: "On-page SEO" as const,
      url: "https://shop.example/",
      measured: "0",
      threshold: "1",
    },
    {
      title: "Images missing alt text",
      severity: "warning" as const,
      category: "On-page SEO" as const,
      url: "https://shop.example/",
      measured: "5",
      threshold: "0",
    },
  ];
  assert.equal(
    classifyLeadTier({ score: 54, critical: 1, findings: warningFindings, issues: ["a"] }, 60, true, true, true),
    "qualified",
  );
  assert.equal(
    classifyLeadTier({ score: 71, critical: 2, findings: warningFindings, issues: ["a"] }, 60, true, true, true),
    "qualified",
  );
  assert.equal(
    classifyLeadTier({ score: 71, critical: 0, findings: warningFindings, issues: ["a", "b"] }, 60, true, true, true),
    "pitch",
  );
  assert.equal(
    classifyLeadTier({ score: 71, critical: 0, findings: [warningFindings[0]], issues: ["a"] }, 60, true, true, true),
    "healthy",
  );
  assert.equal(
    classifyLeadTier({ score: 82, critical: 0, findings: warningFindings, issues: ["a", "b"] }, 60, true, true, true),
    "healthy",
  );
  assert.equal(
    classifyLeadTier({ score: 65, critical: 0, findings: warningFindings, issues: ["a"] }, 60, false, true, true),
    "uncertain",
  );
  assert.equal(
    classifyLeadTier({ score: null, critical: 0, findings: [], issues: ["Timed out after retry"] }, 60, false, false, false),
    "unknown",
  );
});

