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

let memory: StoreData | null = null;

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
        workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        audits: Array.isArray(parsed.audits) ? parsed.audits : [],
        results: Array.isArray(parsed.results) ? parsed.results : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        proxies: Array.isArray(parsed.proxies) ? parsed.proxies : [],
      };
      return memory;
    }
  } catch (err) {
    console.warn("[store] Could not read persisted data, starting fresh:", err);
  }
  memory = emptyStore();
  return memory;
}

function persist(data: StoreData): void {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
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
    if (id && /^[a-f0-9-]{36}$/.test(id)) {
      const existing = db.workspaces.find((w) => w.id === id);
      if (existing) return { workspace: { ...existing }, created: false };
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
    persist(db);
    return { ...job, progress: structuredClone(job.progress) };
  },

  updateJob(id: string, patch: Partial<Pick<JobRecord, "status" | "progress">>): void {
    const db = load();
    const idx = db.jobs.findIndex((j) => j.id === id);
    if (idx === -1) return;
    db.jobs[idx] = {
      ...db.jobs[idx],
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.progress !== undefined ? { progress: structuredClone(patch.progress) } : {}),
    };
    persist(db);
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
    const record: AuditRecord = {
      id: crypto.randomUUID(),
      domain,
      country,
      created: new Date().toISOString(),
      data: structuredClone(data),
    };
    db.audits.push(record);
    persist(db);
    return { ...record };
  },

  addResult(job: string, audit: string | null, data: Lead): ResultRecord {
    const db = load();
    const record: ResultRecord = {
      id: crypto.randomUUID(),
      job,
      audit,
      data: structuredClone(data),
    };
    db.results.push(record);
    persist(db);
    return { ...record };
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
