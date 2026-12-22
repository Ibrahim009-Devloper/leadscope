import type { Job, Lead } from "../model";

export type WorkspaceState = {
  saved: string[];
  blocked: string[];
  balance: string | null;
  ready: boolean;
  jobs: Job[];
  rows: { job: string; data: Lead }[];
};

export type HydratePayload = {
  jobs: Job[];
  rows: { job: string; data: Lead }[];
  saved: string[];
  blocked: string[];
};

export const WORKSPACE_STORAGE_KEY = "leadscope.workspace.v1";
export const ACTIVE_JOB_STORAGE_KEY = "leadscope.activeJob.v1";
const MAX_LOCAL_JOBS = 20;

export function mergeWorkspaceState(
  server: WorkspaceState,
  local: WorkspaceState | null,
): { merged: WorkspaceState; missingOnServer: HydratePayload | null } {
  if (!local) {
    return { merged: server, missingOnServer: null };
  }

  const serverJobIds = new Set(server.jobs.map((j) => j.id));
  const missingJobs: Job[] = [];
  const missingJobIds = new Set<string>();

  for (const lj of local.jobs || []) {
    if (!lj || !lj.id || lj.id === "demo" || serverJobIds.has(lj.id)) continue;
    const localJobRows = (local.rows || []).filter((r) => r.job === lj.id);
    const wasRunning = lj.status === "Discovering" || lj.status === "Auditing";
    const recoveredJob: Job = wasRunning
      ? {
          ...lj,
          status: "Interrupted",
          progress: {
            ...lj.progress,
            finishedAt: lj.progress.finishedAt || new Date().toISOString(),
            workers: (lj.progress.workers || []).map((w) =>
              w.status === "working"
                ? { ...w, status: "error", stage: "Interrupted by restart" }
                : w,
            ),
            note:
              localJobRows.length > 0
                ? `Search interrupted by server restart (${localJobRows.length} partial results kept). Start a new search for a complete run.`
                : "Search interrupted by server restart before results were saved.",
          },
        }
      : lj;
    missingJobs.push(recoveredJob);
    missingJobIds.add(recoveredJob.id);
  }

  const mergedJobs = [...server.jobs, ...missingJobs]
    .sort((a, b) => Date.parse(b.created || "") - Date.parse(a.created || ""))
    .slice(0, MAX_LOCAL_JOBS);
  const keptJobIds = new Set(mergedJobs.map((j) => j.id));

  const missingRows = (local.rows || []).filter(
    (r) => r && missingJobIds.has(r.job) && keptJobIds.has(r.job),
  );

  // Merge saved/blocked only if the server workspace looks freshly wiped (after container restart)
  const serverIsFresh =
    server.jobs.length === 0 &&
    server.rows.length === 0 &&
    server.saved.length === 0 &&
    server.blocked.length === 0;

  const saved = serverIsFresh && local.saved?.length ? [...new Set(local.saved)] : server.saved;
  const blocked =
    serverIsFresh && local.blocked?.length ? [...new Set(local.blocked)] : server.blocked;

  const mergedRows = [...server.rows, ...missingRows].filter(
    (r) => keptJobIds.has(r.job) && !blocked.includes(r.data.domain),
  );

  const needsHydrate =
    missingJobs.length > 0 ||
    (serverIsFresh && (saved.length > 0 || blocked.length > 0));

  return {
    merged: {
      ...server,
      saved,
      blocked,
      jobs: mergedJobs,
      rows: mergedRows,
    },
    missingOnServer: needsHydrate
      ? {
          jobs: missingJobs.filter((j) => keptJobIds.has(j.id)),
          rows: missingRows,
          saved,
          blocked,
        }
      : null,
  };
}

export function loadLocalWorkspace(): WorkspaceState | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    if (!Array.isArray(parsed.jobs) || !Array.isArray(parsed.rows)) return null;
    return {
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      blocked: Array.isArray(parsed.blocked) ? parsed.blocked : [],
      balance: typeof parsed.balance === "string" ? parsed.balance : null,
      ready: typeof parsed.ready === "boolean" ? parsed.ready : true,
      jobs: parsed.jobs,
      rows: parsed.rows,
    };
  } catch {
    return null;
  }
}

export function saveLocalWorkspace(state: WorkspaceState): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const trimmedJobs = state.jobs.slice(0, MAX_LOCAL_JOBS);
    const jobIds = new Set(trimmedJobs.map((j) => j.id));
    const trimmedRows = state.rows
      .filter((r) => jobIds.has(r.job))
      .map((r) => ({
        job: r.job,
        data: { ...r.data, proof: undefined },
      }));
    const payload: WorkspaceState = {
      saved: state.saved,
      blocked: state.blocked,
      balance: state.balance,
      ready: state.ready,
      jobs: trimmedJobs,
      rows: trimmedRows,
    };
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors safely
  }
}

export function loadActiveJobId(): string {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "demo";
    return window.localStorage.getItem(ACTIVE_JOB_STORAGE_KEY) || "demo";
  } catch {
    return "demo";
  }
}

export function saveActiveJobId(jobId: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(ACTIVE_JOB_STORAGE_KEY, jobId || "demo");
  } catch {
    // Ignore storage quota or private-mode errors safely
  }
}
