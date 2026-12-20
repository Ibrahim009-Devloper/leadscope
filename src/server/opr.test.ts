import test from "node:test";
import assert from "node:assert/strict";
import { extractPageRankValue, parseProxyConfig } from "./opr";

test("parseProxyConfig parses OPEN_PAGERANK_PROXY_URL", () => {
  const cfg = parseProxyConfig({
    OPEN_PAGERANK_PROXY_URL: "http://demoUser:demoPass@203.0.113.10:8080",
  });
  assert.deepEqual(cfg, {
    host: "203.0.113.10",
    port: 8080,
    username: "demoUser",
    password: "demoPass",
    protocol: "http:",
  });
});

test("parseProxyConfig parses split host/port/user/pass env vars", () => {
  const cfg = parseProxyConfig({
    OPEN_PAGERANK_PROXY_HOST: "203.0.113.11",
    OPEN_PAGERANK_PROXY_PORT: "3128",
    OPEN_PAGERANK_PROXY_USER: "alice",
    OPEN_PAGERANK_PROXY_PASS: "secret",
  });
  assert.deepEqual(cfg, {
    host: "203.0.113.11",
    port: 3128,
    username: "alice",
    password: "secret",
    protocol: "http:",
  });
});

test("parseProxyConfig rejects invalid schemes and ports", () => {
  assert.equal(parseProxyConfig({ OPEN_PAGERANK_PROXY_URL: "socks5://203.0.113.10:1080" }), null);
  assert.equal(parseProxyConfig({ OPEN_PAGERANK_PROXY_HOST: "203.0.113.10", OPEN_PAGERANK_PROXY_PORT: "99999" }), null);
  assert.equal(parseProxyConfig({}), null);
});

test("extractPageRankValue reads decimal rank safely", () => {
  assert.equal(
    extractPageRankValue({ response: [{ page_rank_decimal: 6.42 }] }),
    6.42,
  );
  assert.equal(extractPageRankValue({ response: [] }), null);
  assert.equal(extractPageRankValue(null), null);
});
