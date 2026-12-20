import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanEmail,
  cleanPhone,
  classifySocialUrl,
  ensureHttpsUrl,
  extractContactsFromPages,
  isValidDomain,
  normalizeDomain,
} from "./crawl-utils";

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
  const result = extractContactsFromPages([html]);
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
  // Encode "hello@acme-skin.co.uk" with XOR key 0x3a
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
