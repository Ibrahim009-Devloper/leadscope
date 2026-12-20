import { useEffect, useState } from "react";
import { country, type Lead } from "@/model";
import { ArrowLeft, Printer, LoaderCircle } from "lucide-react";

type ReportResponse = {
  id: string;
  created: string;
  data: Lead;
};

export default function ReportPage({ id }: { id: string }) {
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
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
  }, [id]);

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
          <LoaderCircle size={16} /> Loading audit report…
        </p>
      </main>
    );
  }

  if (error || !report) {
    return (
      <main className="report">
        <header>
          <b>Leadscope</b>
          <a href="/">
            <ArrowLeft size={14} /> Back to explorer
          </a>
        </header>
        <h1>Report unavailable</h1>
        <p>{error || "This report may have been revoked or does not exist."}</p>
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
      <h3>Findings ({l.issues.length})</h3>
      {l.issues.length ? (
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
