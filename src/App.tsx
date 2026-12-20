import { useState, useEffect, useRef, type FormEvent } from "react";
import {
  Compass,
  History,
  Bookmark,
  ShieldBan,
  KeyRound,
  PanelLeft,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Plus,
  Search,
  Download,
  FileSpreadsheet,
  ArrowDownWideNarrow,
  Globe,
  Layers,
  SlidersHorizontal,
  X,
  BookOpen,
  ExternalLink,
  FileText,
  Trash2,
  Check,
  Copy,
  Menu,
  LoaderCircle,
  ArrowRight,
  FlaskConical,
  RefreshCw,
  LifeBuoy,
  ShieldCheck,
  Mail,
  Phone,
  Link2,
  Server,
  Activity,
  Play,
  Pause,
  Zap,
  ChevronUp,
} from "lucide-react";
import {
  type Lead,
  type Job,
  type PublicProxy,
  type WorkerState,
  samples,
  regions,
  demo,
  country,
} from "@/model";
import { Cards, SymbolMark, Brand, Place, Platform, Score } from "./visuals";
import { download } from "./export";
import { formatWebsiteUrl, splitSocialColumns } from "@/utils/export-utils";
import ReportPage from "./ReportPage";

type State = {
  saved: string[];
  blocked: string[];
  balance: string | null;
  ready: boolean;
  jobs: Job[];
  rows: { job: string; data: Lead }[];
};

const nav = [
  "Lead explorer",
  "Search history",
  "Saved leads",
  "Proxies",
  "Suppression list",
  "API keys",
];
const icons = [Compass, History, Bookmark, Server, ShieldBan, KeyRound];
const intro = [
  "Discover and qualify businesses with SEO opportunities.",
  "Track discovery jobs and revisit previous results.",
  "Your bookmarked businesses across all searches.",
  "Add Webshare proxies, auto-authenticate, and assign 1 proxy per worker.",
  "Exclude domains from future searches, results and reports.",
  "Manage optional paid enrichment for qualified leads.",
];
const endpoint = "/api/workspace";
const proxiesEndpoint = "/api/proxies";
const WORKER_TARGET = 10;
const initial: State = {
  saved: [],
  blocked: [],
  balance: null,
  ready: true,
  jobs: [],
  rows: [],
};

function LeadscopeWorkspace() {
  const [state, set] = useState<State>(initial);
  const [view, V] = useState(0);
  const [job, J] = useState("demo");
  const [modal, M] = useState("");
  const [menu, U] = useState("");
  const [selected, S] = useState<string[]>([]);
  const [filters, F] = useState(["", "", "", "", "Worst SEO first", "all"]);
  const [page, P] = useState(0);
  const [lead, L] = useState<Lead | null>(null);
  const [busy, B] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, E] = useState("");
  const [toast, T] = useState("");
  const [collapsed, C] = useState(false);
  const [mobile, H] = useState(false);
  const [link, R] = useState("");
  const [showCopyFallback, setShowCopyFallback] = useState(false);
  const [test, A] = useState("");
  const [paid, Y] = useState(false);
  const [target, N] = useState("25");
  const [proxies, setProxies] = useState<PublicProxy[]>([]);
  const [proxyInput, setProxyInput] = useState("");
  const [proxyBusy, setProxyBusy] = useState(false);
  const [proxyNote, setProxyNote] = useState("");
  const [proxyErr, setProxyErr] = useState("");
  const [activityOpen, setActivityOpen] = useState(true);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const loaded = useRef(false);

  async function refreshProxies() {
    try {
      const res = await fetch(proxiesEndpoint, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && Array.isArray(data.proxies)) {
        setProxies(data.proxies as PublicProxy[]);
      }
    } catch {
      // Non-fatal on initial load
    }
  }

  async function proxyAction(
    action: string,
    params: Record<string, unknown> = {},
  ) {
    if (proxyBusy) return;
    setProxyBusy(true);
    setProxyErr("");
    setProxyNote("");
    try {
      const res = await fetch(proxiesEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...params }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Proxy action failed.");
      if (Array.isArray(data.proxies)) {
        setProxies(data.proxies as PublicProxy[]);
      }
      if (action === "add") {
        const added = Array.isArray(data.added)
          ? (data.added as PublicProxy[])
          : [];
        const readyCount = added.filter((x) => x.status === "ready").length;
        const failCount = added.filter((x) => x.status !== "ready").length;
        const dup = Number(data.duplicates || 0);
        const inv = Array.isArray(data.invalidLines)
          ? data.invalidLines.length
          : 0;
        const summary = `Added ${added.length} · ${readyCount} ready · ${failCount} failed${dup ? ` · ${dup} duplicates` : ""}${inv ? ` · ${inv} invalid lines` : ""}`;
        setProxyNote(summary);
        T(
          readyCount > 0
            ? `${readyCount} ${readyCount === 1 ? "proxy" : "proxies"} authenticated and ready`
            : summary,
        );
        if (readyCount > 0 && inv === 0 && failCount === 0) {
          setProxyInput("");
        }
      } else if (action === "testAll") {
        const list = (data.proxies || []) as PublicProxy[];
        const readyCount = list.filter((x) => x.status === "ready").length;
        T(`Tested all proxies · ${readyCount} ready`);
      } else if (action === "test") {
        const u = data.updated as PublicProxy | undefined;
        T(
          u?.status === "ready"
            ? `Proxy ready (${u.outboundIp || u.host} · ${u.latencyMs ?? 0}ms)`
            : `Proxy check failed: ${u?.lastError || "Auth error"}`,
        );
      } else if (action === "rebalance") {
        const assigned = ((data.proxies || []) as PublicProxy[]).filter(
          (x) => x.assignedWorker !== null,
        ).length;
        T(`Smart Proxy Control assigned ${assigned} worker${assigned === 1 ? "" : "s"}`);
      } else if (action === "clearFailed") {
        T(`Removed ${Number(data.removed || 0)} failed proxies`);
      } else if (action === "delete") {
        T("Proxy removed");
      } else if (action === "toggle") {
        T("Proxy updated and workers rebalanced");
      }
    } catch (e) {
      setProxyErr(e instanceof Error ? e.message : "Proxy action failed.");
    } finally {
      setProxyBusy(false);
    }
  }

  async function refresh(first = false) {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.jobs)) {
        throw new Error(data?.error || "Unable to load workspace.");
      }
      set(data as State);
      if (first && data.jobs[0]) J(data.jobs[0].id);
    } catch {
      T("Unable to load workspace. Please reload.");
    }
  }

  const running = state.jobs.some((j) =>
    ["Discovering", "Auditing"].includes(j.status),
  );

  useEffect(() => {
    if (!loaded.current) {
      loaded.current = true;
      void refresh(true);
      void refreshProxies();
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        M("");
        U("");
        H(false);
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => void refresh(), 1500);
    const ticker = setInterval(() => setNowTick(Date.now()), 1000);
    return () => {
      clearInterval(id);
      clearInterval(ticker);
    };
  }, [running]);

  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => T(""), 3800);
      return () => clearTimeout(id);
    }
  }, [toast]);

  function reset() {
    F(["", "", "", "", "Worst SEO first", "all"]);
    S([]);
    P(0);
  }

  function go(n: number, id?: string) {
    reset();
    V(n);
    if (id) J(id);
    M("");
    H(false);
    U("");
    E("");
    A("");
  }

  function open(m: string, l?: Lead) {
    M(m);
    L(l || null);
    E("");
    R("");
    setShowCopyFallback(false);
    Y(false);
    N("25");
    U("");
    H(false);
  }

  function change(i: number, s: string) {
    F(filters.map((x, k) => (k === i ? s : x)));
    P(0);
    S([]);
    U("");
  }

  async function handleExport(leads: Lead[], xlsx: boolean, label: string) {
    if (!leads.length || exporting) return;
    setExporting(true);
    try {
      await download(leads, xlsx, label);
      T(
        xlsx
          ? `Excel report downloaded (${leads.length} lead${leads.length === 1 ? "" : "s"})`
          : `CSV exported (${leads.length} lead${leads.length === 1 ? "" : "s"})`,
      );
    } catch {
      E("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function post(action: string, params: Record<string, unknown> = {}) {
    if (busy) return;
    E("");
    B(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...params }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Request failed.");
      if (action === "report") {
        R(location.origin + "/report/" + data.id);
        setShowCopyFallback(false);
        return;
      }
      if (action === "test") {
        A("Connected · $" + data.balance + " balance");
        return;
      }
      if (action === "connect" || action === "disconnect") A("");
      const wasSaved =
        action === "save" &&
        typeof params.domain === "string" &&
        state.saved.includes(params.domain);
      await refresh();
      if (action === "start") {
        setActivityOpen(true);
        go(0, data.id);
        T("Scraping started — 10 parallel workers active");
      } else if (action === "save") {
        T(wasSaved ? "Removed from saved leads" : "Lead saved");
      } else {
        M("");
        T(
          (
            {
              block: "Domain suppressed",
              restore: "Domain restored",
              connect: "Credentials encrypted and saved",
              disconnect: "DataForSEO disconnected",
            } as Record<string, string>
          )[action] || "Saved",
        );
      }
      if (action === "block" || action === "save") {
        S(selected.filter((x) => x !== params.domain));
      }
    } catch (e) {
      E(e instanceof Error ? e.message : "Request failed.");
    } finally {
      B(false);
    }
  }

  const current = state.jobs.find((j) => j.id === job) || demo;
  const all = [...samples, ...state.rows.map((x) => x.data)].filter(
    (l) => !state.blocked.includes(l.domain),
  );
  const saved = all.filter(
    (l, i) =>
      state.saved.includes(l.domain) &&
      all.findIndex((a) => a.domain === l.domain) === i,
  );
  const base =
    view === 2
      ? saved
      : job === "demo"
        ? all.filter((l) => l.logo != null)
        : state.rows.filter((r) => r.job === job).map((r) => r.data);
  const qualified = base.filter((l) => l.status === "qualified");
  const ls = base.filter(
    (l) => view === 2 || filters[5] === "all" || l.status === filters[5],
  );
  const p = current.progress;
  const readyProxiesCount = proxies.filter((x) => x.status === "ready").length;
  const assignedProxiesCount = proxies.filter(
    (x) => x.status === "ready" && x.assignedWorker !== null,
  ).length;
  const isJobRunning = ["Discovering", "Auditing"].includes(current.status);
  const jobWorkers: WorkerState[] =
    p.workers && p.workers.length > 0
      ? p.workers
      : Array.from({ length: WORKER_TARGET }, (_, idx) => ({
          id: idx + 1,
          status: isJobRunning ? "idle" : "done",
          proxyLabel: "Direct",
          completed: 0,
          failed: 0,
          pagesScanned: 0,
        }));
  const activeWorkersCount = jobWorkers.filter((w) => w.status === "working").length;
  const elapsedSec = (() => {
    const startMs = Date.parse(p.startedAt || current.created || "");
    if (!Number.isFinite(startMs)) return 0;
    const endMs = p.finishedAt
      ? Date.parse(p.finishedAt)
      : isJobRunning
        ? nowTick
        : startMs;
    return Math.max(0, Math.floor((endMs - startMs) / 1000));
  })();
  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;
  const liveEmails =
    p.emailsFound ?? base.filter((l) => Boolean(l.email?.trim())).length;
  const livePhones =
    p.phonesFound ?? base.filter((l) => Boolean(l.phone?.trim())).length;
  const liveSocials =
    p.socialsFound ??
    base.filter(
      (l) => Boolean(l.social?.trim()) || Object.values(l.socialLinks || {}).some(Boolean),
    ).length;
  const livePages =
    p.pagesScanned ?? base.reduce((acc, l) => acc + (l.pages?.length || 0), 0);
  const progressMax = Math.max(current.target, p.discovered || 0, 1);
  const progressVal =
    current.status === "Discovering"
      ? Math.max(1, Math.round(progressMax * 0.08))
      : Math.min(progressMax, Math.max(p.audited, p.qualified));

  const filtered = ls
    .filter(
      (l) =>
        [l.name, l.domain, l.niche, l.email || "", l.phone || ""]
          .join(" ")
          .toLowerCase()
          .includes(filters[0].toLowerCase()) &&
        (!filters[1] || country(l.country) === filters[1]) &&
        (!filters[2] || l.platform === filters[2]) &&
        (!filters[3] ||
          (filters[3] === "Unknown / N/A"
            ? l.score === null
            : l.score !== null &&
              (filters[3] === "Below 20"
                ? l.score < 20
                : filters[3] === "20 – 39"
                  ? l.score >= 20 && l.score < 40
                  : l.score >= 40))),
    )
    .sort((a, b) =>
      filters[4] === "Business A–Z"
        ? a.name.localeCompare(b.name)
        : filters[4] === "Most issues"
          ? b.issues.length - a.issues.length
          : ((a.score ?? 101) - (b.score ?? 101)) *
            (filters[4] === "Best SEO first" ? -1 : 1),
    );

  const pg = Math.min(page, Math.max(0, Math.ceil(filtered.length / 10) - 1));
  const visible = filtered.slice(pg * 10, pg * 10 + 10);
  const every =
    visible.length > 0 && visible.every((l) => selected.includes(l.domain));
  const exportList = selected.length
    ? filtered.filter((l) => selected.includes(l.domain))
    : filtered;
  const exportLabel =
    view === 2
      ? "Saved Leads"
      : job === "demo"
        ? "Sample Leads"
        : current.query;

  function dropdown(
    title: string,
    index: number,
    values: string[],
    Icon?: typeof Search,
  ) {
    return (
      <div className="drop">
        <button
          className={filters[index] && index !== 4 ? "activefilter" : ""}
          onClick={() => U(menu === title ? "" : title)}
        >
          {Icon && <Icon size={15} />}
          {filters[index] || title}
          <ChevronDown size={14} />
        </button>
        {menu === title && (
          <div className="options">
            {(index === 4 ? values : ["", ...values]).map((v) => (
              <button key={v} onClick={() => change(index, v)}>
                {v ||
                  "All " +
                    (index === 1
                      ? "countries"
                      : index === 2
                        ? "platforms"
                        : "scores")}
                {filters[index] === v && <Check size={14} />}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  function credentials(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitEvent = e.nativeEvent as SubmitEvent;
    const action = submitEvent.submitter?.getAttribute("value") || "test";
    void post(action, Object.fromEntries(new FormData(e.currentTarget)));
  }

  const start = (
    <button className="primary" onClick={() => open("New search")}>
      <Plus size={18} />
      New search
    </button>
  );
  const warning = error && <p className="warning">{error}</p>;

  const leadSocials = lead ? splitSocialColumns(lead.social, lead.socialLinks) : null;
  const leadSocialEntries = leadSocials
    ? [
        ["Instagram", leadSocials.instagram],
        ["Facebook", leadSocials.facebook],
        ["LinkedIn", leadSocials.linkedin],
        ["X / Twitter", leadSocials.x],
        ["YouTube", leadSocials.youtube],
        ["TikTok", leadSocials.tiktok],
        ["Pinterest", leadSocials.pinterest],
      ].filter(([, val]) => Boolean(val))
    : [];

  return (
    <div
      className={
        "shell " + (collapsed ? "collapsed " : "") + (mobile ? "mobile" : "")
      }
      onClick={(e) => {
        if (!(e.target as Element).closest(".drop")) U("");
      }}
    >
      {mobile && <div className="shade" onClick={() => H(false)} />}
      <aside>
        <div className="wordmark">
          <SymbolMark />
          Leadscope
        </div>
        <nav>
          {nav.map((item, i) => {
            const Icon = icons[i];
            return (
              <div key={item}>
                {(i === 0 || i === 3) && (
                  <label>{i === 0 ? "Workspace" : "Management"}</label>
                )}
                <button
                  className={view === i ? "current" : ""}
                  onClick={() => {
                    go(i);
                    if (i === 3) void refreshProxies();
                  }}
                >
                  <Icon size={18} />
                  {item}
                  {i === 2 && saved.length > 0 && <small>{saved.length}</small>}
                  {i === 3 && proxies.length > 0 && (
                    <small className={readyProxiesCount > 0 ? "ok-badge" : ""}>
                      {readyProxiesCount}
                    </small>
                  )}
                </button>
              </div>
            );
          })}
        </nav>
        <div className="bottom">
          <button onClick={() => open("Quick guide")}>
            <BookOpen size={18} />
            Quick guide
          </button>
          <button onClick={() => open("Help & resources")}>
            <LifeBuoy size={18} />
            Help & resources
          </button>
        </div>
        <button className="profile" onClick={() => open("Your workspace")}>
          <span>AM</span>
          <div>
            <b>Alex Morgan</b>
            <small>Personal workspace</small>
          </div>
          <ChevronRight size={15} />
        </button>
      </aside>
      <div className="work">
        <header>
          <button
            className="icon desk"
            aria-label="Toggle sidebar"
            onClick={() => C(!collapsed)}
          >
            <PanelLeft size={18} />
          </button>
          <button
            className="icon mob"
            aria-label="Menu"
            onClick={() => H(true)}
          >
            <Menu size={20} />
          </button>
          <i />
          <span>Workspace</span>
          <ChevronRight size={14} />
          <b>{nav[view]}</b>
          <div className="right" />
          {job === "demo" && view === 0 && (
            <button className="demo" onClick={() => open("Quick guide")}>
              <FlaskConical size={14} />
              Sample data
            </button>
          )}
          <button
            className={"status" + (running ? " live" : "")}
            onClick={() => {
              if (running && state.jobs[0]) go(0, state.jobs[0].id);
              else go(1);
            }}
          >
            <em />
            {running ? "Scraping live · 10 workers" : "System online"}
          </button>
        </header>
        <main>
          <div className="heading">
            <div>
              <h1>{nav[view]}</h1>
              <p>{intro[view]}</p>
            </div>
            {view < 3 && start}
          </div>
          {!modal && warning}
          {view === 0 && job === "demo" && (
            <Cards demo leads={qualified} total={486} />
          )}
          {view === 0 && job !== "demo" && (
            <section className={"panel job" + (isJobRunning ? " job-live" : "")}>
              <div className="row job-head">
                <div className="job-title-wrap">
                  <h2>
                    {current.query} · {current.region}
                  </h2>
                  <span className={"job-pill " + (isJobRunning ? "is-live" : current.status === "Failed" ? "is-err" : "is-done")}>
                    {isJobRunning && <i className="pulse-dot" />}
                    {isJobRunning ? `Scraping live · ${current.status}` : current.status}
                  </span>
                </div>
                <div className="job-meta-right">
                  <span className="meta-chip">
                    <Activity size={13} />
                    {isJobRunning
                      ? `${activeWorkersCount}/${p.workerCount || WORKER_TARGET} active`
                      : `${p.workerCount || WORKER_TARGET} workers`}
                  </span>
                  <span className="meta-chip">
                    <Server size={13} />
                    {readyProxiesCount > 0
                      ? `${readyProxiesCount} proxy pool`
                      : "Direct"}
                  </span>
                  <span className="meta-chip mono">{elapsedLabel}</span>
                </div>
              </div>
              <p className="job-sub">
                {isJobRunning
                  ? current.status === "Discovering"
                    ? "Searching business directories and preparing 10 parallel workers..."
                    : `Crawling homepage, contact, about & support pages across 10 workers · ${p.audited} of ${p.discovered || current.target} audited`
                  : `${p.qualified} of ${current.target} qualified · ${p.audited} audited · ${liveEmails} emails · ${livePhones} phones · ${liveSocials} with socials`}
              </p>
              <div className="job-bar" role="progressbar" aria-valuenow={progressVal} aria-valuemax={progressMax}>
                <div
                  className={"job-bar-fill" + (isJobRunning ? " animated" : "")}
                  style={{ width: `${Math.min(100, Math.round((progressVal / progressMax) * 100))}%` }}
                />
              </div>
              <div className="kpi-grid">
                <div><span>Discovered</span><b>{p.discovered}</b></div>
                <div><span>Audited</span><b>{p.audited}</b></div>
                <div><span>Scraped</span><b>{p.scraped}</b></div>
                <div><span>Emails</span><b>{liveEmails}</b></div>
                <div><span>Phones</span><b>{livePhones}</b></div>
                <div><span>Socials</span><b>{liveSocials}</b></div>
                <div><span>Pages</span><b>{livePages}</b></div>
                <div><span>Failed</span><b>{p.failed}</b></div>
              </div>
              {p.note && <p className="job-note">{p.note}</p>}
              {(isJobRunning || (p.workers && p.workers.length > 0)) && (
                <div className="worker-section">
                  <div className="worker-head">
                    <h3>Parallel worker pool ({jobWorkers.length} workers)</h3>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => go(3)}
                    >
                      Manage proxies ({readyProxiesCount} ready)
                    </button>
                  </div>
                  <div className="worker-grid">
                    {jobWorkers.map((w) => (
                      <div key={w.id} className={"worker-card w-" + w.status}>
                        <div className="worker-top">
                          <span className="worker-id">
                            <i className={"w-dot " + w.status} />
                            W{w.id}
                          </span>
                          <span className="worker-proxy" title={w.proxyLabel}>
                            {w.proxyLabel}
                          </span>
                        </div>
                        <div className="worker-stage" title={w.domain || w.stage || "Idle"}>
                          {w.status === "working"
                            ? `${w.domain || "Starting"}`
                            : w.status === "error"
                              ? w.stage || "Error"
                              : w.status === "done"
                                ? "Finished"
                                : "Waiting"}
                        </div>
                        <div className="worker-foot">
                          <span>{w.status === "working" ? w.stage || "Auditing" : `${w.completed} ok`}</span>
                          <span>{w.pagesScanned}p</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {(p.activity && p.activity.length > 0) && (
                <div className="activity-wrap">
                  <button
                    type="button"
                    className="activity-toggle"
                    onClick={() => setActivityOpen(!activityOpen)}
                  >
                    <Activity size={14} />
                    Live activity ({p.activity.length})
                    {activityOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  {activityOpen && (
                    <div className="activity-feed">
                      {p.activity.slice(0, 16).map((ev, idx) => (
                        <div key={`${ev.ts}-${idx}`} className={"act-row act-" + ev.kind}>
                          <span className="act-ts">
                            {new Date(ev.ts).toLocaleTimeString([], {
                              hour12: false,
                              hour: "2-digit",
                              minute: "2-digit",
                              second: "2-digit",
                            })}
                          </span>
                          <span className="act-w">
                            {ev.workerId > 0 ? `W${ev.workerId}` : "SYS"}
                          </span>
                          <span className="act-msg">{ev.message}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <small className="job-credit">
                Discovery © OpenStreetMap contributors · Multi-page contact & OpenSEO analysis
              </small>
            </section>
          )}
          {(view === 0 || view === 2) && (
            <section className="panel results">
              <div className="tabletop">
                <h2>
                  {view === 2 ? (
                    "Saved leads"
                  ) : job === "demo" ? (
                    "Lead results"
                  ) : (
                    <select
                      aria-label="Lead status filter"
                      value={filters[5]}
                      onChange={(e) => change(5, e.target.value)}
                    >
                      {["all", "qualified", "healthy", "uncertain", "unknown"].map(
                        (x) => (
                          <option key={x} value={x}>
                            {x === "all" ? "All results" : x[0].toUpperCase() + x.slice(1)} (
                            {x === "all" ? base.length : base.filter((l) => l.status === x).length})
                          </option>
                        ),
                      )}
                    </select>
                  )}{" "}
                  {job === "demo" || view === 2 ? (
                    <span>{filtered.length}</span>
                  ) : null}
                </h2>
                <div className="right" />
                {selected.length > 0 && (
                  <button className="clear" onClick={() => S([])}>
                    {selected.length} selected <X size={13} />
                  </button>
                )}
                <button
                  className="xlsx-btn"
                  disabled={!filtered.length || exporting}
                  onClick={() => void handleExport(exportList, true, exportLabel)}
                >
                  {exporting ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <FileSpreadsheet size={16} />
                  )}
                  Download XLSX
                </button>
                <div className="drop">
                  <button
                    disabled={!filtered.length || exporting}
                    onClick={() => U(menu === "export" ? "" : "export")}
                  >
                    <Download size={16} />
                    Export
                    <ChevronDown size={14} />
                  </button>
                  {menu === "export" && (
                    <div className="options end">
                      <button
                        onClick={() => {
                          U("");
                          void handleExport(exportList, true, exportLabel);
                        }}
                      >
                        <FileSpreadsheet size={15} />
                        Excel Report (.xlsx)
                      </button>
                      <button
                        onClick={() => {
                          U("");
                          void handleExport(exportList, false, exportLabel);
                        }}
                      >
                        <Download size={15} />
                        CSV Spreadsheet (.csv)
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <div className="filters">
                <div className="find">
                  <Search size={17} />
                  <input
                    placeholder="Search leads, emails, phones..."
                    value={filters[0]}
                    onChange={(e) => change(0, e.target.value)}
                  />
                  {filters[0] && (
                    <button
                      className="icon"
                      aria-label="Clear search"
                      onClick={() => change(0, "")}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                {dropdown(
                  "Country",
                  1,
                  Array.from(new Set(ls.map((l) => country(l.country)))).sort(),
                  Globe,
                )}
                {dropdown(
                  "Platform",
                  2,
                  Array.from(new Set(ls.map((l) => l.platform))).sort(),
                  Layers,
                )}
                {dropdown(
                  "SEO score",
                  3,
                  ["Below 20", "20 – 39", "40 and above", "Unknown / N/A"],
                  SlidersHorizontal,
                )}
                <div className="right" />
                {dropdown(
                  "Sort",
                  4,
                  [
                    "Worst SEO first",
                    "Best SEO first",
                    "Most issues",
                    "Business A–Z",
                  ],
                  ArrowDownWideNarrow,
                )}
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select page"
                          checked={every}
                          onChange={() =>
                            S(
                              every
                                ? selected.filter(
                                    (x) => !visible.some((l) => x === l.domain),
                                  )
                                : [
                                    ...new Set([
                                      ...selected,
                                      ...visible.map((l) => l.domain),
                                    ]),
                                  ],
                            )
                          }
                        />
                      </th>
                      <th>Business</th>
                      <th>Country</th>
                      <th>Platform</th>
                      <th>
                        <button
                          onClick={() =>
                            change(
                              4,
                              filters[4] === "Worst SEO first"
                                ? "Best SEO first"
                                : "Worst SEO first",
                            )
                          }
                        >
                          SEO score{" "}
                          {filters[4] === "Best SEO first" ? "↑" : "↓"}
                        </button>
                      </th>
                      <th>Top issues</th>
                      <th colSpan={2} />
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((l) => (
                      <tr
                        key={l.domain}
                        onClick={() => open("Lead details", l)}
                        className={
                          selected.includes(l.domain) ? "selected" : ""
                        }
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={"Select " + l.name}
                            checked={selected.includes(l.domain)}
                            onChange={(e) =>
                              S(
                                e.target.checked
                                  ? [...selected, l.domain]
                                  : selected.filter((x) => x !== l.domain),
                              )
                            }
                          />
                        </td>
                        <td>
                          <button className="business">
                            <Brand l={l} />
                            <span>
                              <b>{l.name}</b>
                              <small>{l.domain}</small>
                            </span>
                          </button>
                        </td>
                        <td>
                          <Place code={l.country} />
                        </td>
                        <td>
                          <Platform name={l.platform} />
                        </td>
                        <td>
                          <Score value={l.score} />
                        </td>
                        <td>
                          <div className="issue">
                            <span>{l.issues[0] || "None detected"}</span>
                            {l.issues.length > 1 && (
                              <small title={l.issues.slice(1).join(", ")}>
                                +{l.issues.length - 1}
                              </small>
                            )}
                          </div>
                        </td>
                        <td>
                          <button
                            className="icon bookmark"
                            aria-label={
                              state.saved.includes(l.domain)
                                ? `Remove bookmark for ${l.name}`
                                : `Save lead ${l.name}`
                            }
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void post("save", { domain: l.domain });
                            }}
                          >
                            <Bookmark
                              size={18}
                              fill={
                                state.saved.includes(l.domain)
                                  ? "#fb6548"
                                  : "none"
                              }
                              stroke={
                                state.saved.includes(l.domain)
                                  ? "#fb6548"
                                  : "#8b93a3"
                              }
                            />
                          </button>
                        </td>
                        <td>
                          <ChevronRight size={17} color="#8f98a8" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!visible.length && (
                <div className="empty">
                  <Search size={25} />
                  <h3>
                    {view === 2 && !saved.length
                      ? "No saved leads yet"
                      : "No matching leads"}
                  </h3>
                  <p>
                    {view === 2 && !saved.length
                      ? "Bookmark a business in the explorer to save it here."
                      : "Change your filters or start another search."}
                  </p>
                  <button
                    onClick={() =>
                      view === 2 && !saved.length ? go(0) : reset()
                    }
                  >
                    {view === 2 && !saved.length
                      ? "Explore leads"
                      : "Reset filters"}
                  </button>
                </div>
              )}
              <footer>
                {job === "demo" && view === 0 && (
                  <span>
                    <FlaskConical size={14} /> Sample data
                  </span>
                )}
                <div className="right" />
                {filtered.length ? pg * 10 + 1 : 0}–{pg * 10 + visible.length}{" "}
                of {filtered.length}
                <button
                  aria-label="Previous page"
                  disabled={!pg}
                  onClick={() => P(pg - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  aria-label="Next page"
                  disabled={(pg + 1) * 10 >= filtered.length}
                  onClick={() => P(pg + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </footer>
            </section>
          )}
          {view === 1 && (
            <section className="panel list">
              {[...state.jobs, demo].map((j) => (
                <button key={j.id} onClick={() => go(0, j.id)}>
                  <History size={19} />
                  <div>
                    <b>{j.query}</b>
                    <small>
                      {j.region} ·{" "}
                      {j.created
                        ? new Date(j.created).toLocaleString()
                        : "Illustrative leads only"}
                    </small>
                  </div>
                  <span className="right" />
                  {j.progress.qualified} / {j.target} · {j.status}
                  <ChevronRight size={17} />
                </button>
              ))}
            </section>
          )}
          {view === 3 && (
            <div className="proxy-layout">
              <div className="proxy-kpis">
                <div className="panel pkpi">
                  <span>Saved proxies</span>
                  <b>{proxies.length}</b>
                </div>
                <div className="panel pkpi">
                  <span>Authenticated & ready</span>
                  <b className="txt-ok">{readyProxiesCount}</b>
                </div>
                <div className="panel pkpi">
                  <span>Workers assigned</span>
                  <b>{assignedProxiesCount} / {WORKER_TARGET}</b>
                </div>
                <div className="panel pkpi">
                  <span>Cooldown / failed</span>
                  <b className="txt-warn">
                    {proxies.filter((x) => x.status === "failed" || x.status === "cooldown" || x.status === "needs_reauth").length}
                  </b>
                </div>
              </div>
              <section className="panel settings proxy-card">
                <div className="row">
                  <div>
                    <h2>Add Webshare proxies</h2>
                    <p>
                      Paste one proxy per line. Newly added proxies are automatically authenticated and assigned 1-per-worker across 10 parallel workers.
                    </p>
                  </div>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void proxyAction("add", { text: proxyInput });
                  }}
                >
                  <label>
                    Bulk proxy list (ip:port:username:password or http://user:pass@ip:port)
                    <textarea
                      className="proxy-textarea"
                      rows={5}
                      value={proxyInput}
                      onChange={(e) => setProxyInput(e.target.value)}
                      placeholder={"203.0.113.10:5699:username:password\nhttp://username:password@203.0.113.11:5699"}
                      spellCheck={false}
                    />
                  </label>
                  {proxyErr && <p className="warning">{proxyErr}</p>}
                  {proxyNote && <p className="proxy-ok">{proxyNote}</p>}
                  <div className="row proxy-actions-row">
                    <button className="primary" disabled={proxyBusy || !proxyInput.trim()}>
                      {proxyBusy ? <LoaderCircle size={16} className="spin" /> : <Zap size={16} />}
                      Add & auto-authenticate
                    </button>
                    <button
                      type="button"
                      disabled={proxyBusy || !proxies.length}
                      onClick={() => void proxyAction("testAll")}
                    >
                      <RefreshCw size={15} />
                      Test all
                    </button>
                    <button
                      type="button"
                      disabled={proxyBusy || !readyProxiesCount}
                      onClick={() => void proxyAction("rebalance")}
                    >
                      <Server size={15} />
                      Rebalance workers
                    </button>
                    <button
                      type="button"
                      disabled={
                        proxyBusy ||
                        !proxies.some((x) => x.status === "failed" || x.status === "needs_reauth")
                      }
                      onClick={() => void proxyAction("clearFailed")}
                    >
                      <Trash2 size={15} />
                      Clear failed
                    </button>
                  </div>
                </form>
                <p className="hint">
                  <ShieldCheck size={16} />
                  <span>
                    Passwords are encrypted server-side with AES-256-GCM and never sent back to the browser. Set <code>BYOK_ENCRYPTION_KEY</code> in Secrets to keep saved credentials across server restarts.
                  </span>
                </p>
              </section>
              <section className="panel proxy-table-panel">
                <div className="tabletop">
                  <h2>Smart Proxy Control pool <span>{proxies.length}</span></h2>
                </div>
                {!proxies.length ? (
                  <div className="empty">
                    <Server size={24} />
                    <h3>No proxies added yet</h3>
                    <p>
                      Scraping still works directly, or paste Webshare proxies above to distribute 10 workers across dedicated IPs.
                    </p>
                  </div>
                ) : (
                  <div className="scroll">
                    <table className="proxy-table">
                      <thead>
                        <tr>
                          <th>Host : Port</th>
                          <th>Auth</th>
                          <th>Status</th>
                          <th>Outbound IP</th>
                          <th>Latency</th>
                          <th>Worker</th>
                          <th>OK / Fail</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {proxies.map((px) => (
                          <tr key={px.id}>
                            <td className="mono">{px.host}:{px.port}</td>
                            <td>{px.usernameMasked}</td>
                            <td>
                              <span
                                className={"px-badge px-" + px.status}
                                title={px.lastError || ""}
                              >
                                {px.status === "needs_reauth"
                                  ? "Needs re-auth"
                                  : px.status[0].toUpperCase() + px.status.slice(1)}
                              </span>
                              {px.lastError && px.status !== "ready" && (
                                <small className="px-err">{px.lastError}</small>
                              )}
                            </td>
                            <td className="mono">{px.outboundIp || "—"}</td>
                            <td>{px.latencyMs != null ? `${px.latencyMs} ms` : "—"}</td>
                            <td>
                              {px.assignedWorker !== null ? (
                                <span className="worker-tag">W{px.assignedWorker}</span>
                              ) : (
                                <span className="muted-sm">Standby</span>
                              )}
                            </td>
                            <td>
                              {px.successCount} / {px.failCount}
                            </td>
                            <td>
                              <div className="px-row-btns">
                                <button
                                  type="button"
                                  className="px-mini"
                                  title="Re-authenticate proxy"
                                  disabled={proxyBusy}
                                  onClick={() => void proxyAction("test", { id: px.id })}
                                >
                                  <RefreshCw size={13} />
                                  Test
                                </button>
                                <button
                                  type="button"
                                  className="px-mini"
                                  title={px.enabled ? "Disable proxy" : "Enable proxy"}
                                  disabled={proxyBusy}
                                  onClick={() => void proxyAction("toggle", { id: px.id })}
                                >
                                  {px.enabled ? <Pause size={13} /> : <Play size={13} />}
                                </button>
                                <button
                                  type="button"
                                  className="px-mini danger"
                                  title="Delete proxy"
                                  disabled={proxyBusy}
                                  onClick={() => void proxyAction("delete", { id: px.id })}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
          {view === 4 && (
            <section className="panel settings">
              <h2>Suppress a domain</h2>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void post("block", {
                    domain: new FormData(e.currentTarget).get("domain"),
                  });
                  e.currentTarget.reset();
                }}
              >
                <input name="domain" placeholder="example.com" required />
                <button disabled={busy} className="primary">
                  Add domain
                </button>
              </form>
              <h3>Suppressed domains ({state.blocked.length})</h3>
              {!state.blocked.length && <p>No domains suppressed.</p>}
              {state.blocked.map((domain) => (
                <div className="pair" key={domain}>
                  {domain}
                  <button onClick={() => void post("restore", { domain })}>
                    Restore
                  </button>
                </div>
              ))}
            </section>
          )}
          {view === 5 && (
            <section className="panel settings">
              <h2>DataForSEO</h2>
              {state.balance !== null ? (
                <>
                  <p>Connected · Last verified balance: ${state.balance}</p>
                  <button disabled={busy} onClick={() => void post("disconnect")}>
                    <Trash2 size={15} />
                    Disconnect
                  </button>
                </>
              ) : (
                <form onSubmit={credentials} onChange={() => A("")}>
                  <p>
                    Connect your account for backlink metrics. Only qualified
                    leads in searches you opt into use credits.
                  </p>
                  <label>
                    API login
                    <input name="login" required autoComplete="off" />
                  </label>
                  <label>
                    API password
                    <input
                      type="password"
                      required
                      name="password"
                      autoComplete="new-password"
                    />
                  </label>
                  <div className="row">
                    <button disabled={busy} value="test">
                      <RefreshCw size={15} />
                      Test connection
                    </button>
                    <button
                      value="connect"
                      disabled={busy || !state.ready}
                      className="primary"
                    >
                      Save credentials
                    </button>
                  </div>
                  {test && <p>{test}</p>}
                  {!state.ready && (
                    <p>Server setup required: configure BYOK_ENCRYPTION_KEY.</p>
                  )}
                </form>
              )}
              <p className="hint">
                <ShieldCheck size={16} /> Credentials are encrypted at rest with
                AES-256.
              </p>
            </section>
          )}
        </main>
      </div>
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) M("");
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={modal}
            className="panel dialog"
          >
            <div className="row">
              <h2>{modal}</h2>
              <button className="icon" aria-label="Close" onClick={() => M("")}>
                <X size={20} />
              </button>
            </div>
            {warning}
            {modal === "New search" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = Object.fromEntries(new FormData(e.currentTarget));
                  void post("start", {
                    ...data,
                    target: +target,
                    threshold: +data.threshold,
                    paid,
                  });
                }}
              >
                <p>Find businesses in Europe and North America.</p>
                <label>
                  Business niche or keyword
                  <input
                    name="query"
                    required
                    minLength={2}
                    maxLength={80}
                    autoFocus
                    placeholder="e.g. Shopify skincare stores"
                  />
                </label>
                <label>
                  Target region
                  <select name="region">
                    {regions.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <div className="row">
                  <label>
                    Target leads
                    <input
                      type="number"
                      value={target}
                      min="1"
                      max="100"
                      onChange={(e) => N(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    SEO score below
                    <input
                      name="threshold"
                      type="number"
                      min="1"
                      max="100"
                      defaultValue="60"
                      required
                    />
                  </label>
                </div>
                <p>
                  Sites with 2+ critical issues also qualify. Up to{" "}
                  {Math.min(400, Math.max(+target * 4, 0))} domains checked.
                </p>
                <label className="toggle">
                  <input
                    type="checkbox"
                    disabled={state.balance === null}
                    checked={paid}
                    onChange={(e) => Y(e.target.checked)}
                  />
                  DataForSEO enrichment
                </label>
                {state.balance === null ? (
                  <button type="button" className="clear" onClick={() => go(5)}>
                    Connect API keys to enable <ArrowRight size={14} />
                  </button>
                ) : (
                  paid && (
                    <p>
                      Estimated cost: ${(+target * 0.024036).toFixed(3)} for{" "}
                      {target} Backlinks Summary requests. Only qualified leads
                      are billed. Account rates apply.
                    </p>
                  )
                )}
                {running && (
                  <p>
                    Wait for your current search to finish before starting
                    another.
                  </p>
                )}
                <div className="actions">
                  <button type="button" onClick={() => M("")}>
                    Cancel
                  </button>
                  <button className="primary" disabled={busy || running}>
                    <Search size={16} />
                    Start search
                  </button>
                </div>
              </form>
            )}
            {lead && (
              <>
                <div className="leadtitle">
                  <Brand l={lead} />
                  <div>
                    <h2>{lead.name}</h2>
                    <small>
                      {lead.domain}
                      {lead.logo != null ? " · Sample data" : ""}
                    </small>
                  </div>
                  <div className="right" />
                  <Score value={lead.score} />
                </div>
                <div className="row">
                  <Place code={lead.country} />
                  <Platform name={lead.platform} />
                </div>
                <h3>
                  {lead.score === null
                    ? "Audit unavailable"
                    : `SEO findings · ${lead.critical} critical`}
                </h3>
                {lead.issues.map((x, i) => (
                  <div className="finding" key={i}>
                    {x}
                  </div>
                ))}
                {Object.entries(lead.categories || {}).map(([k, v]) => (
                  <div className="pair" key={k}>
                    {k}
                    <b>{v ?? "N/A"}</b>
                  </div>
                ))}
                <h3>Business contacts & social links</h3>
                <div className="contact-list">
                  <div className="contact-item">
                    <Globe size={15} />
                    <a
                      href={formatWebsiteUrl(lead)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {formatWebsiteUrl(lead)}
                    </a>
                  </div>
                  <div className="contact-item">
                    <Mail size={15} />
                    {lead.email ? (
                      <a href={`mailto:${lead.email.split(",")[0].trim()}`}>
                        {lead.email}
                      </a>
                    ) : (
                      <span>Email N/A</span>
                    )}
                  </div>
                  <div className="contact-item">
                    <Phone size={15} />
                    {lead.phone ? (
                      <a href={`tel:${lead.phone.split(",")[0].trim()}`}>
                        {lead.phone}
                      </a>
                    ) : (
                      <span>Phone N/A</span>
                    )}
                  </div>
                  {leadSocialEntries.length > 0 ? (
                    leadSocialEntries.map(([platformName, urlText]) => (
                      <div className="contact-item" key={platformName}>
                        <Link2 size={15} />
                        <strong>{platformName}:</strong>
                        <a
                          href={urlText.split("\n")[0]}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {urlText.split("\n")[0]}
                        </a>
                      </div>
                    ))
                  ) : (
                    <div className="contact-item">
                      <Link2 size={15} />
                      <span>No social links found</span>
                    </div>
                  )}
                </div>
                {lead.tech && (
                  <div className="pair">
                    Tracking / Tech
                    <b>{lead.tech}</b>
                  </div>
                )}
                {lead.pages && lead.pages.length > 0 && (
                  <div className="pair">
                    Pages crawled
                    <b>{lead.pages.length}</b>
                  </div>
                )}
                {lead.proxyUsed && (
                  <div className="pair">
                    Network route
                    <b>{lead.proxyUsed}</b>
                  </div>
                )}
                {lead.metrics ? (
                  Object.entries(lead.metrics).map(([k, v]) => (
                    <div key={k} className="pair">
                      {k}
                      <b>{v ?? "N/A"}</b>
                    </div>
                  ))
                ) : (
                  <p>
                    Backlinks ·{" "}
                    {state.balance === null ? "BYOK required" : "N/A"}
                  </p>
                )}
                {link ? (
                  <>
                    <div className="row">
                      <a href={link} target="_blank" rel="noopener noreferrer">
                        Open report <ExternalLink size={14} />
                      </a>
                      <button
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(link);
                            T("Link copied");
                          } catch {
                            setShowCopyFallback(true);
                          }
                        }}
                      >
                        <Copy size={15} />
                        Copy link
                      </button>
                    </div>
                    {showCopyFallback && (
                      <input
                        readOnly
                        value={link}
                        aria-label="Shareable report link"
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    )}
                  </>
                ) : (
                  <button
                    className="primary wide"
                    disabled={busy || lead.score === null}
                    onClick={() =>
                      void post("report", {
                        domain: lead.domain,
                        job:
                          lead.logo != null
                            ? "demo"
                            : state.rows.find(
                                (r) =>
                                  r.data.domain === lead.domain &&
                                  (view === 2 || r.job === job),
                              )?.job,
                      })
                    }
                  >
                    {busy ? (
                      <LoaderCircle size={16} className="spin" />
                    ) : (
                      <FileText size={16} />
                    )}
                    Generate full report
                  </button>
                )}
                <button
                  className="xlsx-btn wide"
                  disabled={exporting}
                  onClick={() => void handleExport([lead], true, lead.name)}
                >
                  <FileSpreadsheet size={16} />
                  Download lead (.xlsx)
                </button>
                <div className="actions">
                  <button
                    disabled={busy}
                    onClick={() => void post("block", { domain: lead.domain })}
                  >
                    <ShieldBan size={15} />
                    Suppress domain
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void post("save", { domain: lead.domain })}
                  >
                    <Bookmark size={15} />
                    {state.saved.includes(lead.domain) ? "Unsave" : "Save lead"}
                  </button>
                </div>
              </>
            )}
            {modal === "Quick guide" && (
              <>
                <h3>1. Start a search</h3>
                <p>
                  Choose a niche, region and SEO threshold. The initial
                  workspace contains illustrative businesses on reserved
                  .example domains.
                </p>
                <h3>2. Review opportunities</h3>
                <p>
                  Open a business to review findings, contacts, social links and
                  reports. Lower scores indicate more SEO gaps. Bookmark
                  prospects for later.
                </p>
                <h3>3. Export professional Excel reports</h3>
                <p>
                  Click Download XLSX to export formatted multi-sheet Excel
                  reports with website, email, phone, social links, SEO scores,
                  findings, and summary analytics.
                </p>
                {start}
              </>
            )}
            {modal === "Help & resources" && (
              <>
                <h3>Discovery</h3>
                <p>
                  Lead discovery uses OpenStreetMap contributors’ data across
                  multiple Overpass mirrors, with Common Crawl path checks for
                  store searches and a local business directory fallback.
                </p>
                <h3>SEO health</h3>
                <p>
                  OpenSEO page checks inform the health score. Unavailable
                  measurements are excluded. Unverified matches appear under
                  Uncertain.
                </p>
                <h3>Outreach</h3>
                <p>
                  Use public business details responsibly. Suppressing a domain
                  removes it from your results and revokes shared reports.
                </p>
                <button onClick={() => go(4)}>
                  Suppression list <ChevronRight size={15} />
                </button>
              </>
            )}
            {modal === "Your workspace" && (
              <>
                <h3>Alex Morgan · Personal workspace</h3>
                <p>
                  Your search history, saved leads and API settings are linked
                  to this browser. Clearing cookies will disconnect this
                  workspace.
                </p>
                <button onClick={() => go(1)}>Search history</button>
              </>
            )}
          </section>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default function App() {
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const reportMatch = pathname.match(/^\/report\/([a-f0-9-]{36})\/?$/);
  if (reportMatch) {
    return <ReportPage id={reportMatch[1]} />;
  }
  return <LeadscopeWorkspace />;
}
