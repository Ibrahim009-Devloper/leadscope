import test from "node:test";
import assert from "node:assert/strict";
import { getConcurrencyLimit, isMemoryHigh } from "./memory-guard";

test("getConcurrencyLimit defaults to 4 on Render / production and 6 in dev", () => {
  assert.equal(getConcurrencyLimit(10, { RENDER: "true" }), 4);
  assert.equal(getConcurrencyLimit(10, { NODE_ENV: "production" }), 4);
  assert.equal(getConcurrencyLimit(10, { NODE_ENV: "development" }), 6);
});

test("getConcurrencyLimit respects valid LEADSCOPE_CONCURRENCY and clamps to worker pool", () => {
  assert.equal(getConcurrencyLimit(10, { LEADSCOPE_CONCURRENCY: "3" }), 3);
  assert.equal(getConcurrencyLimit(10, { LEADSCOPE_CONCURRENCY: "50" }), 10);
  assert.equal(getConcurrencyLimit(10, { LEADSCOPE_CONCURRENCY: "0", RENDER: "true" }), 4);
});

test("isMemoryHigh flags RSS at or above soft threshold well below 500MB", () => {
  assert.equal(isMemoryHigh(210, 340), false);
  assert.equal(isMemoryHigh(340, 340), true);
  assert.equal(isMemoryHigh(410, 340), true);
});
