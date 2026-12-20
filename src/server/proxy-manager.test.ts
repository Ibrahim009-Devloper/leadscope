import test from "node:test";
import assert from "node:assert/strict";
import { maskUsername, parseProxyBulkText, parseProxyLine } from "./proxy-manager";

test("parseProxyLine parses Webshare ip:port:user:pass, URL, and ip:port formats", () => {
  assert.deepEqual(parseProxyLine("203.0.113.10:5699:demoUser:demoPass123"), {
    host: "203.0.113.10",
    port: 5699,
    protocol: "http:",
    username: "demoUser",
    password: "demoPass123",
  });

  assert.deepEqual(parseProxyLine("https://alice:s%40cret@203.0.113.11:8443"), {
    host: "203.0.113.11",
    port: 8443,
    protocol: "https:",
    username: "alice",
    password: "s@cret",
  });

  assert.deepEqual(parseProxyLine("203.0.113.12:3128"), {
    host: "203.0.113.12",
    port: 3128,
    protocol: "http:",
  });

  // Passwords containing colons are preserved
  assert.deepEqual(parseProxyLine("203.0.113.13:8080:bob:pa:ss:word"), {
    host: "203.0.113.13",
    port: 8080,
    protocol: "http:",
    username: "bob",
    password: "pa:ss:word",
  });
});

test("parseProxyLine rejects invalid entries and comments", () => {
  assert.equal(parseProxyLine(""), null);
  assert.equal(parseProxyLine("# comment"), null);
  assert.equal(parseProxyLine("203.0.113.10:99999:user:pass"), null);
  assert.equal(parseProxyLine("not-a-proxy"), null);
  assert.equal(parseProxyLine("ftp://user:pass@203.0.113.10:21"), null);
});

test("parseProxyBulkText deduplicates entries and tracks invalid lines", () => {
  const input = [
    "# Webshare export",
    "203.0.113.10:5699:demoUser:demoPass1",
    "203.0.113.10:5699:demoUser:demoPass1",
    "http://alice:pass@203.0.113.11:8080",
    "bad-line-here",
    "",
  ].join("\n");

  const { parsed, invalidLines } = parseProxyBulkText(input);
  assert.equal(parsed.length, 2);
  assert.deepEqual(invalidLines, ["bad-line-here"]);
});

test("maskUsername hides middle characters and handles IP auth", () => {
  assert.equal(maskUsername(undefined), "IP Auth");
  assert.equal(maskUsername("ab"), "a***");
  assert.equal(maskUsername("webshareUser"), "we***er");
});
