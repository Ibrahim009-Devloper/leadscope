import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Job, Lead, ProxyStatus } from "@/model";

export type WorkspaceRecord = {
  id: string;
  saved: string[];
  blocked: string[];
  secret: string | null;
  balance: string | null;
};

export type JobRecord = Job & {
  owner: string;
};

export type AuditRecord = {
  id: string;
  domain: string;
  country: string;
  created: string;
  data: Lead;
};

export type ResultRecord = {
  id: string;
  job: string;
  audit: string | null;
  data: Lead;
};

export type ReportRecord = {
  id: string;
  owner: string;
  created: string;
  data: Lead;
};

export type StoredProxy = {
  id: string;
  host: string;
  port: number;
  protocol: "http:" | "https:";
  usernameMasked: string;
  secret: string | null; // AES-256-GCM encrypted JSON {username, password}
  enabled: boolean;
  status: ProxyStatus;
  outboundIp?: string;
  latencyMs?: number;
  assignedWorker: number | null;
  successCount: number;
  failCount: number;
  consecutiveFailures: number;
  cooldownUntil?: string;
  lastError?: string;
  lastCheckedAt?: string;
  lastUsedAt?: string;
  createdAt: string;
};

type StoreData = {
  workspaces: WorkspaceRecord[];
  jobs: JobRecord[];
  audits: AuditRecord[];
  results: ResultRecord[];
  reports: ReportRecord[];
  proxies: StoredProxy[];
};

const DATA_FILE = process.env.LEADSCOPE_DATA_FILE
  ? path.resolve(process.env.LEADSCOPE_DATA_FILE)
  : path.resolve(process.env.DATA_DIR || process.cwd(), ".leadscope-data.json");
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_AUDITS = 60;
const MAX_JOBS = 25;
const MAX_REPORTS = 40;
const MAX_WORKSPACES = 100;

let memory: StoreData | null = null;
let writeSeq = 0;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function emptyStore(): StoreData {
  return {
    workspaces: [],
    jobs: [],
    audits: [],
    results: [],
    reports: [],
    proxies: [],
  };
}

function load(): StoreData {
  if (memory) return memory;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as Partial<StoreData>;
      memory = {
        workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces.slice(-MAX_WORKSPACES) : [],
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs.slice(-MAX_JOBS) : [],
        audits: Array.isArray(parsed.audits) ? parsed.audits.slice(-MAX_AUDITS) : [],
        results: Array.isArray(parsed.results) ? parsed.results : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports.slice(-MAX_REPORTS) : [],
        proxies: Array.isArray(parsed.proxies) ? parsed.proxies : [],
      };
      // Prune orphaned results from dropped jobs
      const keptJobIds = new Set(memory.jobs.map((j) => j.id));
      memory.results = memory.results.filter((r) => keptJobIds.has(r.job));

      // Any job still Discovering/Auditing on fresh boot belonged to a restarted process;
      // mark it Interrupted honestly rather than leaving workers stuck or claiming Completed.
      let recoveredInterrupted = false;
      for (const j of memory.jobs) {
        if (j.status === "Discovering" || j.status === "Auditing") {
          j.status = "Interrupted";
          j.progress.finishedAt = j.progress.finishedAt || new Date().toISOString();
          j.progress.note =
            "Search was interrupted by a server restart before all stores finished. Start a new search to run remaining stores.";
          if (Array.isArray(j.progress.workers)) {
            j.progress.workers = j.progress.workers.map((w) =>
              w.status === "working"
                ? { ...w, status: "error", stage: "Interrupted by restart" }
                : w,
            );
          }
          recoveredInterrupted = true;
        }
      }
      if (recoveredInterrupted) {
        persist(memory, true);
      }
      return memory;
    }
  } catch (err) {
    console.warn("[store] Could not read persisted data, starting fresh:", err);
  }
  memory = emptyStore();
  return memory;
}

function persist(data: StoreData, immediate = true): void {
  if (!immediate) {
    if (!pendingTimer) {
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        if (memory) persist(memory, true);
      }, 1500);
      pendingTimer.unref?.();
    }
    return;
  }
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.${++writeSeq}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), "utf8");
    fs.renameSync(tmp, DATA_FILE);
  } catch {
    // Ephemeral / read-only fallback: keep state in memory without crashing.
  }
}

export const store = {
  ping(): boolean {
    load();
    return true;
  },

  getOrCreateWorkspace(id?: string): { workspace: WorkspaceRecord; created: boolean } {
    const db = load();
    const validId = id && /^[a-f0-9-]{36}$/.test(id) ? id : null;
    if (validId) {
      const existing = db.workspaces.find((w) => w.id === validId);
      if (existing) return { workspace: { ...existing }, created: false };
      // Preserve the client's existing UUID across ephemeral container restarts
      const restored: WorkspaceRecord = {
        id: validId,
        saved: [],
        blocked: [],
        secret: null,
        balance: null,
      };
      db.workspaces.push(restored);
      persist(db);
      return { workspace: { ...restored }, created: false };
    }
    const workspace: WorkspaceRecord = {
      id: crypto.randomUUID(),
      saved: [],
      blocked: [],
      secret: null,
      balance: null,
    };
    db.workspaces.push(workspace);
    persist(db);
    return { workspace: { ...workspace }, created: true };
  },

  getWorkspace(id: string): WorkspaceRecord | undefined {
    const db = load();
    const found = db.workspaces.find((w) => w.id === id);
    return found ? { ...found } : undefined;
  },

  updateWorkspace(id: string, patch: Partial<WorkspaceRecord>): WorkspaceRecord | undefined {
    const db = load();
    const idx = db.workspaces.findIndex((w) => w.id === id);
    if (idx === -1) return undefined;
    db.workspaces[idx] = { ...db.workspaces[idx], ...patch, id };
    persist(db);
    return { ...db.workspaces[idx] };
  },

  listJobs(owner: string): JobRecord[] {
    const db = load();
    return db.jobs
      .filter((j) => j.owner === owner)
      .sort((a, b) => Date.parse(b.created) - Date.parse(a.created))
      .map((j) => ({ ...j, progress: structuredClone(j.progress) }));
  },

  findActiveJob(owner: string): JobRecord | undefined {
    const db = load();
    return db.jobs.find(
      (j) =>
        j.owner === owner &&
        (j.status === "Discovering" || j.status === "Auditing"),
    );
  },

  createJob(input: Omit<JobRecord, "id" | "created">): JobRecord {
    const db = load();
    const job: JobRecord = {
      ...input,
      id: crypto.randomUUID(),
      created: new Date().toISOString(),
      progress: structuredClone(input.progress),
    };
    db.jobs.push(job);
    if (db.jobs.length > MAX_JOBS) {
      db.jobs = db.jobs.slice(-MAX_JOBS);
      const activeIds = new Set(db.jobs.map((x) => x.id));
      db.results = db.results.filter((r) => activeIds.has(r.job));
    }
    persist(db);
    return { ...job, progress: structuredClone(job.progress) };
  },

  updateJob(id: string, patch: Partial<Pick<JobRecord, "status" | "progress">>): void {
    const db = load();
    const idx = db.jobs.findIndex((j) => j.id === id);
    if (idx === -1) return;
    const nextStatus = patch.status !== undefined ? patch.status : db.jobs[idx].status;
    db.jobs[idx] = {
      ...db.jobs[idx],
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.progress !== undefined ? { progress: structuredClone(patch.progress) } : {}),
    };
    const isTerminal =
      nextStatus === "Completed" ||
      nextStatus === "Failed" ||
      nextStatus === "Interrupted";
    persist(db, isTerminal);
  },

  findRecentAudit(domain: string, country: string): AuditRecord | undefined {
    const db = load();
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    const matches = db.audits
      .filter(
        (a) =>
          a.domain === domain &&
          a.country === country &&
          Date.parse(a.created) > cutoff,
      )
      .sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
    return matches[0] ? { ...matches[0] } : undefined;
  },

  createAudit(domain: string, country: string, data: Lead): AuditRecord {
    const db = load();
    const slim: Lead = {
      ...structuredClone(data),
      proof: data.proof ? data.proof.slice(0, 400) : undefined,
    };
    const record: AuditRecord = {
      id: crypto.randomUUID(),
      domain,
      country,
      created: new Date().toISOString(),
      data: slim,
    };
    // Replace existing cached audit for the same domain+country instead of duplicating
    db.audits = db.audits.filter(
      (a) => !(a.domain === domain && a.country === country),
    );
    db.audits.push(record);
    if (db.audits.length > MAX_AUDITS) {
      db.audits = db.audits.slice(-MAX_AUDITS);
    }
    persist(db, false);
    return { ...record };
  },

  addResult(job: string, audit: string | null, data: Lead): ResultRecord {
    const db = load();
    const slim: Lead = { ...structuredClone(data), proof: undefined };
    const record: ResultRecord = {
      id: crypto.randomUUID(),
      job,
      audit,
      data: slim,
    };
    db.results.push(record);
    persist(db, false);
    return { ...record };
  },

  hydrateWorkspace(
    owner: string,
    payload: {
      jobs: Job[];
      rows: { job: string; data: Lead }[];
      saved?: string[];
      blocked?: string[];
    },
  ): number {
    const db = load();
    const wIdx = db.workspaces.findIndex((w) => w.id === owner);
    if (wIdx === -1) return 0;

    const existingJobIds = new Set(db.jobs.map((j) => j.id));
    let addedJobs = 0;
    const newlyAddedJobIds = new Set<string>();

    for (const rawJob of payload.jobs.slice(0, 20)) {
      if (!rawJob || typeof rawJob.id !== "string" || !/^[a-f0-9-]{36}$/.test(rawJob.id)) {
        continue;
      }
      if (existingJobIds.has(rawJob.id)) continue;
      if (rawJob.status === "Discovering" || rawJob.status === "Auditing") continue;
      db.jobs.push({
        ...rawJob,
        owner,
        progress: structuredClone(rawJob.progress),
      });
      existingJobIds.add(rawJob.id);
      newlyAddedJobIds.add(rawJob.id);
      addedJobs++;
    }

    for (const rawRow of payload.rows.slice(0, 600)) {
      if (!rawRow || !newlyAddedJobIds.has(rawRow.job) || !rawRow.data?.domain) continue;
      db.results.push({
        id: crypto.randomUUID(),
        job: rawRow.job,
        audit: null,
        data: { ...structuredClone(rawRow.data), proof: undefined },
      });
    }

    const w = db.workspaces[wIdx];
    let updatedWorkspace = false;
    if (w.saved.length === 0 && Array.isArray(payload.saved) && payload.saved.length > 0) {
      w.saved = [...new Set(payload.saved.filter((d) => typeof d === "string").slice(0, 200))];
      updatedWorkspace = true;
    }
    if (w.blocked.length === 0 && Array.isArray(payload.blocked) && payload.blocked.length > 0) {
      w.blocked = [...new Set(payload.blocked.filter((d) => typeof d === "string").slice(0, 200))];
      updatedWorkspace = true;
    }

    if (addedJobs > 0 || updatedWorkspace) {
      persist(db, true);
    }
    return addedJobs;
  },

  listWorkspaceRows(owner: string): { job: string; data: Lead }[] {
    const db = load();
    const jobOrder = new Map<string, number>();
    for (const j of db.jobs) {
      if (j.owner === owner) jobOrder.set(j.id, Date.parse(j.created));
    }
    return db.results
      .filter((r) => jobOrder.has(r.job))
      .sort((a, b) => (jobOrder.get(b.job) ?? 0) - (jobOrder.get(a.job) ?? 0))
      .map((r) => ({ job: r.job, data: structuredClone(r.data) }));
  },

  createReport(owner: string, data: Lead): ReportRecord {
    const db = load();
    const record: ReportRecord = {
      id: crypto.randomUUID(),
      owner,
      created: new Date().toISOString(),
      data: structuredClone(data),
    };
    db.reports.push(record);
    if (db.reports.length > MAX_REPORTS) {
      db.reports = db.reports.slice(-MAX_REPORTS);
    }
    persist(db);
    return { ...record };
  },

  getReport(id: string): ReportRecord | undefined {
    const db = load();
    const found = db.reports.find((r) => r.id === id);
    return found ? { ...found, data: structuredClone(found.data) } : undefined;
  },

  deleteReportsForDomain(owner: string, domain: string): number {
    const db = load();
    const before = db.reports.length;
    db.reports = db.reports.filter(
      (r) => !(r.owner === owner && r.data.domain === domain),
    );
    const removed = before - db.reports.length;
    if (removed > 0) persist(db);
    return removed;
  },

  // --- Proxy CRUD ---
  listProxies(): StoredProxy[] {
    const db = load();
    return db.proxies.map((p) => ({ ...p }));
  },

  getProxy(id: string): StoredProxy | undefined {
    const db = load();
    const found = db.proxies.find((p) => p.id === id);
    return found ? { ...found } : undefined;
  },

  addProxy(input: Omit<StoredProxy, "id" | "createdAt">): StoredProxy {
    const db = load();
    const record: StoredProxy = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    db.proxies.push(record);
    persist(db);
    return { ...record };
  },

  updateProxy(id: string, patch: Partial<StoredProxy>): StoredProxy | undefined {
    const db = load();
    const idx = db.proxies.findIndex((p) => p.id === id);
    if (idx === -1) return undefined;
    db.proxies[idx] = { ...db.proxies[idx], ...patch, id };
    persist(db);
    return { ...db.proxies[idx] };
  },

  deleteProxy(id: string): boolean {
    const db = load();
    const before = db.proxies.length;
    db.proxies = db.proxies.filter((p) => p.id !== id);
    const removed = db.proxies.length < before;
    if (removed) persist(db);
    return removed;
  },

  deleteFailedProxies(): number {
    const db = load();
    const before = db.proxies.length;
    db.proxies = db.proxies.filter(
      (p) => p.status !== "failed" && p.status !== "needs_reauth",
    );
    const removed = before - db.proxies.length;
    if (removed > 0) persist(db);
    return removed;
  },
};
