import { useEffect, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, Clock, Cpu, RefreshCw } from 'lucide-react';
import { api, type StoredSpan, type TraceDetail, type TraceSummary } from '../lib/api';
import { Badge, Button, Card, CardHeader } from '../components/ui/Primitives';

interface TraceWaterfallProps {
  selectedTraceId: string | null;
  onSelectTrace: (traceId: string) => void;
}

export function TraceWaterfall({ selectedTraceId, onSelectTrace }: TraceWaterfallProps) {
  const [traces, setTraces] = useState<TraceSummary[]>([]);
  const [otlpEnabled, setOtlpEnabled] = useState(false);
  const [detail, setDetail] = useState<TraceDetail | null>(null);
  const [selectedSpan, setSelectedSpan] = useState<StoredSpan | null>(null);
  const [loading, setLoading] = useState(true);

  async function refreshList() {
    setLoading(true);
    try {
      const res = await api.listTraces();
      setTraces(res.traces);
      setOtlpEnabled(res.otlpEnabled);
      const targetId = selectedTraceId ?? res.traces[0]?.traceId ?? null;
      if (targetId) {
        onSelectTrace(targetId);
        const d = await api.getTrace(targetId);
        setDetail(d);
        setSelectedSpan(d.spans[0] ?? null);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedTraceId) return;
    api
      .getTrace(selectedTraceId)
      .then((d) => {
        setDetail(d);
        setSelectedSpan(d.spans[0] ?? null);
      })
      .catch(() => {});
  }, [selectedTraceId]);

  const totalDuration = detail?.summary.durationMs ?? 1;

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <Card className="flex flex-col overflow-hidden">
        <CardHeader
          title="Recorded OTel Traces"
          subtitle={otlpEnabled ? 'SQLite + OTLP Exporter active' : 'Local SQLite Span Store'}
          action={
            <Button size="sm" variant="ghost" onClick={refreshList} loading={loading}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          }
        />
        <div className="divide-y divide-[var(--border-subtle)] overflow-y-auto max-h-[620px]">
          {traces.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              No traces yet. Run a prompt in Agent Studio to capture OpenTelemetry spans.
            </div>
          ) : (
            traces.map((t) => {
              const active = t.traceId === detail?.summary.traceId;
              return (
                <button
                  key={t.traceId}
                  type="button"
                  onClick={() => onSelectTrace(t.traceId)}
                  className={`flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                      {t.rootSpanName}
                    </span>
                    {t.hasError ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                    )}
                  </div>
                  <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
                    <span>{t.traceId.slice(0, 12)}</span>
                    <span>
                      {t.durationMs.toFixed(1)}ms · {t.spanCount} spans
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
                    <span>in:{t.totalInputTokens}</span>
                    <span>out:{t.totalOutputTokens}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </Card>

      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader
            title={detail ? `One Agent Run as OTel Spans — ${detail.summary.rootSpanName}` : 'Span Waterfall'}
            subtitle="OpenTelemetry GenAI Semantic Conventions (gen_ai.*) — tokens, latency & errors on every span"
            action={
              detail && (
                <div className="flex shrink-0 items-center gap-2 font-mono text-xs whitespace-nowrap">
                  <Badge tone="info" className="whitespace-nowrap">
                    <Clock className="h-3 w-3 shrink-0" />
                    {detail.summary.durationMs.toFixed(1)} ms
                  </Badge>
                  <Badge tone="success" className="whitespace-nowrap">
                    <Cpu className="h-3 w-3 shrink-0" />
                    {detail.summary.totalInputTokens + detail.summary.totalOutputTokens} tok
                  </Badge>
                </div>
              )
            }
          />
          <div className="p-5">
            {!detail ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                Select a trace on the left to inspect its waterfall timeline.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {detail.spans.map((span) => {
                  const leftPct = Math.min(95, (span.offsetMs / totalDuration) * 100);
                  const widthPct = Math.max(4, Math.min(100 - leftPct, (span.durationMs / totalDuration) * 100));
                  const isTool = span.name.startsWith('execute_tool');
                  const isAgent = span.name.startsWith('invoke_agent');
                  const isSelected = selectedSpan?.spanId === span.spanId;

                  const barColor =
                    span.statusCode === 'ERROR'
                      ? 'bg-[var(--danger-text)]'
                      : isAgent
                        ? 'bg-sky-500'
                        : isTool
                          ? 'bg-[var(--accent-primary)]'
                          : 'bg-indigo-500';

                  return (
                    <button
                      key={span.spanId}
                      type="button"
                      onClick={() => setSelectedSpan(span)}
                      className={`grid grid-cols-[270px_1fr_72px] items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div
                        className="flex items-center gap-1.5 truncate font-mono text-xs text-[var(--text-primary)]"
                        style={{ paddingLeft: `${span.depth * 14}px` }}
                      >
                        {span.depth > 0 && (
                          <span className="text-[var(--text-muted)]">└</span>
                        )}
                        <span className="truncate font-medium">{span.name}</span>
                      </div>

                      <div className="relative h-4 w-full overflow-hidden rounded bg-[var(--bg-elevated)]">
                        <div
                          className={`absolute top-0.5 bottom-0.5 rounded ${barColor}`}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        />
                      </div>

                      <div className="text-right font-mono text-[11px] text-[var(--text-secondary)]">
                        {span.durationMs.toFixed(1)}ms
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        {selectedSpan && (
          <Card>
            <CardHeader
              title={`Span Attributes — ${selectedSpan.name}`}
              subtitle={`Span ID: ${selectedSpan.spanId} · Status: ${selectedSpan.statusCode}`}
              action={
                <Badge tone={selectedSpan.statusCode === 'ERROR' ? 'danger' : 'success'}>
                  <Activity className="h-3 w-3" />
                  {selectedSpan.durationMs.toFixed(2)} ms
                </Badge>
              }
            />
            <div className="grid gap-2 p-5 sm:grid-cols-2">
              {Object.entries(selectedSpan.attributes).map(([key, value]) => (
                <div
                  key={key}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">{key}</div>
                  <div className="mt-0.5 break-all font-mono text-xs text-[var(--text-primary)]">
                    {String(value)}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
