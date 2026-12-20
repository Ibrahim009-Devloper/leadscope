import { useEffect, useState } from "react";
import { country, type Lead } from "@/model";
import { ArrowLeft, Printer, LoaderCircle } from "lucide-react";

type ReportResponse = {
  id: string;
  created: string;
  data: Lead;
};

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export default function ReportPage({ id }: { id: string }) {
  const validId = UUID_RE.test(id);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [error, setError] = useState(validId ? "" : "Invalid report ID. This report does not exist.");
  const [loading, setLoading] = useState(validId);

  useEffect(() => {
    if (!validId) return;
    let active = true;
    fetch(`/api/report/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Report not found.");
        return json as ReportResponse;
      })
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load report.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, validId]);

  if (loading) {
    return (
      <main className="report">
        <header>
          <b>Leadscope</b>
          <a href="/">
            <ArrowLeft size={14} /> Back to explorer
          </a>
        </header>
        <p style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <LoaderCircle size={16} className="spin" /> Loading audit report...
        </p>
      </main>
    );
  }

  if (error || !report) {
    return (
      <main className="report report-404">
        <header>
          <b>Leadscope</b>
          <a href="/">
            <ArrowLeft size={14} /> Back to explorer
          </a>
        </header>
        <p className="report-code">404</p>
        <h1>Report not found</h1>
        <p>{error || "This report may have been revoked or does not exist."}</p>
        <div className="row" style={{ justifyContent: "flex-start", marginTop: 18 }}>
          <a className="report-cta" href="/">
            <ArrowLeft size={14} /> Return to Lead explorer
          </a>
        </div>
      </main>
    );
  }

  const l = report.data;
  return (
    <main className="report">
      <header>
        <b>Leadscope</b>
        <div className="row">
          <a href="/">
            <ArrowLeft size={14} /> Explorer
          </a>
          <button onClick={() => window.print()}>
            <Printer size={14} /> Print / Save PDF
          </button>
        </div>
      </header>
      <p>
        SEO AUDIT REPORT {l.domain.endsWith(".example") ? " • SAMPLE DATA" : ""}
      </p>
      <h1>{l.name}</h1>
      <p>
        {l.domain} · {country(l.country)} · {l.platform}
      </p>
      <h2>SEO health · {l.score ?? "N/A"}/100</h2>
      <h3>Findings ({l.findings?.length ?? l.issues.length})</h3>
      {l.findings && l.findings.length > 0 ? (
        l.findings.map((f, idx) => (
          <div className="finding-card" key={`${f.title}-${idx}`}>
            <div className="finding-head">
              <b>{f.title}</b>
              <span className={`f-sev sev-${f.severity}`}>{f.category}</span>
            </div>
            <div className="finding-meta">
              <span>{f.url}</span>
              <span>Measured: {f.measured}</span>
              <span>Target: {f.threshold}</span>
            </div>
          </div>
        ))
      ) : l.issues.length ? (
        l.issues.map((i) => <div key={i}>{i}</div>)
      ) : (
        <div>No issues detected.</div>
      )}
      <h3>Audit metrics</h3>
      {Object.entries({ ...l.categories, ...l.metrics }).map(([k, v]) => (
        <div key={k}>
          {k}
          <b>{v == null ? "N/A" : +Number(v).toFixed(3)}</b>
        </div>
      ))}
      <p>Unavailable measurements are excluded from the health score.</p>
    </main>
  );
}
