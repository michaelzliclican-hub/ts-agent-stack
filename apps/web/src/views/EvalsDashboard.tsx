import { useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, RefreshCw, XCircle } from 'lucide-react';
import { api, type EvalReport } from '../lib/api';
import { Badge, Button, Card, CardHeader } from '../components/ui/Primitives';

export function EvalsDashboard() {
  const [report, setReport] = useState<EvalReport | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const data = await api.getLatestEvals();
      if (data && data.available !== false && Array.isArray(data.cases)) {
        setReport(data);
      } else {
        setReport(null);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader
          title="Typed Eval Suite & CI Thresholds"
          subtitle="Automated trajectory, policy compliance, structured output, and latency budget scoring"
          action={
            <Button size="sm" variant="secondary" onClick={load} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Report
            </Button>
          }
        />

        {!report ? (
          <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
            <FlaskConical className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
            <p className="mt-2">
              No eval report found yet. Run <code className="font-mono">pnpm eval</code> in your
              terminal to execute the 6 evaluation cases and populate this dashboard.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-5 p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="text-xs text-[var(--text-muted)]">Aggregate Score</div>
                <div className="mt-1 font-mono text-2xl font-bold text-[var(--accent-primary)]">
                  {(report.aggregateScore * 100).toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="text-xs text-[var(--text-muted)]">CI Gate Threshold</div>
                <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)]">
                  {(report.threshold * 100).toFixed(0)}%
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="text-xs text-[var(--text-muted)]">CI Status</div>
                <div className="mt-2">
                  <Badge tone={report.passed ? 'success' : 'danger'}>
                    {report.passed ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> PASSED
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3.5 w-3.5" /> FAILED
                      </>
                    )}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {report.cases.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {c.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)]">"{c.prompt}"</div>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="text-[var(--text-muted)]">{c.durationMs}ms</span>
                      <Badge tone={c.passed ? 'success' : 'danger'}>
                        {(c.score * 100).toFixed(0)}%
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {c.scorers.map((s) => (
                      <div
                        key={s.name}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between font-medium">
                          <span>{s.name}</span>
                          <span className="font-mono text-[var(--accent-primary)]">
                            {(s.score * 100).toFixed(0)}%
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[var(--text-muted)]">{s.reason}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
