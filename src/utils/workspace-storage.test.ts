import test from "node:test";
import assert from "node:assert/strict";
import { mergeWorkspaceState, type WorkspaceState } from "./workspace-storage";
import type { Job, Lead } from "../model";

function makeJob(id: string, query: string, status = "Completed"): Job {
  return {
    id,
    query,
    region: "United Kingdom",
    target: 10,
    threshold: 60,
    paid: false,
    status,
    created: "2026-12-21T05:00:00.000Z",
    progress: {
      audited: 10,
      discovered: 10,
      failed: 0,
      qualified: 0,
      cached: 0,
      scraped: 10,
    },
  };
}

function makeLead(domain: string): Lead {
  return {
    domain,
    name: domain,
    country: "GB",
    platform: "Shopify",
    score: 72,
    issues: ["Images missing alt text"],
    critical: 0,
    niche: "Shopify clothing stores",
    status: "pitch",
  };
}

test("mergeWorkspaceState recovers completed jobs, rows, saved & blocked after server restart", () => {
  const ukId = "11111111-1111-4111-8111-111111111111";
  const usId = "22222222-2222-4222-8222-222222222222";
  const local: WorkspaceState = {
    saved: ["uskees.com"],
    blocked: ["spam.example"],
    balance: null,
    ready: true,
    jobs: [makeJob(ukId, "Shopify clothing stores"), makeJob(usId, "skincare")],
    rows: [
      { job: ukId, data: makeLead("uskees.com") },
      { job: usId, data: makeLead("glossier.com") },
    ],
  };
  const freshServer: WorkspaceState = {
    saved: [],
    blocked: [],
    balance: null,
    ready: true,
    jobs: [],
    rows: [],
  };

  const { merged, missingOnServer } = mergeWorkspaceState(freshServer, local);
  assert.equal(merged.jobs.length, 2);
  assert.equal(merged.rows.length, 2);
  assert.deepEqual(merged.saved, ["uskees.com"]);
  assert.deepEqual(merged.blocked, ["spam.example"]);
  assert.ok(missingOnServer);
  assert.equal(missingOnServer.jobs.length, 2);
  assert.equal(missingOnServer.rows.length, 2);
});

test("mergeWorkspaceState prefers authoritative server state when jobs already exist on server", () => {
  const id = "33333333-3333-4333-8333-333333333333";
  const server: WorkspaceState = {
    saved: [],
    blocked: [],
    balance: null,
    ready: true,
    jobs: [makeJob(id, "skincare", "Completed")],
    rows: [{ job: id, data: makeLead("tatcha.com") }],
  };
  const local: WorkspaceState = {
    saved: ["old-unsaved.com"],
    blocked: [],
    balance: null,
    ready: true,
    jobs: [makeJob(id, "skincare", "Auditing")],
    rows: [],
  };

  const { merged, missingOnServer } = mergeWorkspaceState(server, local);
  assert.equal(merged.jobs[0].status, "Completed");
  assert.equal(merged.rows.length, 1);
  // Server already has jobs, so user's explicit unsave on server is respected
  assert.deepEqual(merged.saved, []);
  assert.equal(missingOnServer, null);
});

test("mergeWorkspaceState marks mid-run jobs as Interrupted (never Completed) after server restart", () => {
  const ukId = "44444444-4444-4444-8444-444444444444";
  const runningJob: Job = {
    ...makeJob(ukId, "Shopify clothing stores", "Auditing"),
    progress: {
      audited: 9,
      discovered: 15,
      failed: 0,
      qualified: 0,
      cached: 0,
      scraped: 9,
      workers: [
        {
          id: 1,
          status: "working",
          domain: "finisterre.com",
          stage: "Scanning",
          proxyLabel: "Direct",
          completed: 3,
          failed: 0,
          pagesScanned: 12,
        },
      ],
    },
  };
  const local: WorkspaceState = {
    saved: [],
    blocked: [],
    balance: null,
    ready: true,
    jobs: [runningJob],
    rows: [{ job: ukId, data: makeLead("uskees.com") }],
  };
  const freshServer: WorkspaceState = {
    saved: [],
    blocked: [],
    balance: null,
    ready: true,
    jobs: [],
    rows: [],
  };

  const { merged } = mergeWorkspaceState(freshServer, local);
  assert.equal(merged.jobs[0].status, "Interrupted");
  assert.equal(merged.rows.length, 1);
  assert.equal(merged.jobs[0].progress.workers?.[0].status, "error");
  assert.match(merged.jobs[0].progress.note || "", /interrupted/i);
});
