import type Database from 'better-sqlite3';

export interface StoredSpan {
  spanId: string;
  traceId: string;
  parentSpanId: string | null;
  name: string;
  kind: number;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  statusCode: 'UNSET' | 'OK' | 'ERROR';
  statusMessage: string | null;
  attributes: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface TraceSummary {
  traceId: string;
  rootSpanName: string;
  agentName: string;
  startTimeMs: number;
  durationMs: number;
  spanCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  hasError: boolean;
  createdAt: string;
}

export interface TraceDetail {
  summary: TraceSummary;
  spans: Array<StoredSpan & { offsetMs: number; depth: number }>;
}

export function initOtelSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS otel_spans (
      span_id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      parent_span_id TEXT,
      name TEXT NOT NULL,
      kind INTEGER NOT NULL DEFAULT 0,
      start_time_ms REAL NOT NULL,
      end_time_ms REAL NOT NULL,
      duration_ms REAL NOT NULL,
      status_code TEXT NOT NULL DEFAULT 'UNSET',
      status_message TEXT,
      attributes_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_otel_spans_trace_id ON otel_spans(trace_id);
    CREATE INDEX IF NOT EXISTS idx_otel_spans_start ON otel_spans(start_time_ms DESC);
  `);
}

export class SqliteSpanStore {
  constructor(private readonly db: Database.Database) {
    initOtelSchema(db);
  }

  insertSpan(span: StoredSpan): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO otel_spans (
        span_id, trace_id, parent_span_id, name, kind,
        start_time_ms, end_time_ms, duration_ms,
        status_code, status_message, attributes_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      span.spanId,
      span.traceId,
      span.parentSpanId,
      span.name,
      span.kind,
      span.startTimeMs,
      span.endTimeMs,
      span.durationMs,
      span.statusCode,
      span.statusMessage,
      JSON.stringify(span.attributes),
      span.createdAt,
    );
  }

  listTraces(limit = 30): TraceSummary[] {
    const rows = this.db
      .prepare(`
        SELECT trace_id
        FROM otel_spans
        GROUP BY trace_id
        ORDER BY MAX(start_time_ms) DESC
        LIMIT ?
      `)
      .all(limit) as Array<{ trace_id: string }>;

    const summaries: TraceSummary[] = [];
    for (const row of rows) {
      const detail = this.getTrace(row.trace_id);
      if (detail) {
        summaries.push(detail.summary);
      }
    }
    return summaries;
  }

  getTrace(traceId: string): TraceDetail | null {
    const rows = this.db
      .prepare(`
        SELECT
          span_id, trace_id, parent_span_id, name, kind,
          start_time_ms, end_time_ms, duration_ms,
          status_code, status_message, attributes_json, created_at
        FROM otel_spans
        WHERE trace_id = ?
        ORDER BY CASE WHEN parent_span_id IS NULL THEN 0 ELSE 1 END, start_time_ms ASC
      `)
      .all(traceId) as Array<{
      span_id: string;
      trace_id: string;
      parent_span_id: string | null;
      name: string;
      kind: number;
      start_time_ms: number;
      end_time_ms: number;
      duration_ms: number;
      status_code: 'UNSET' | 'OK' | 'ERROR';
      status_message: string | null;
      attributes_json: string;
      created_at: string;
    }>;

    if (rows.length === 0) return null;

    const parsed: StoredSpan[] = rows.map((r) => ({
      spanId: r.span_id,
      traceId: r.trace_id,
      parentSpanId: r.parent_span_id,
      name: r.name,
      kind: r.kind,
      startTimeMs: r.start_time_ms,
      endTimeMs: r.end_time_ms,
      durationMs: r.duration_ms,
      statusCode: r.status_code,
      statusMessage: r.status_message,
      attributes: JSON.parse(r.attributes_json) as Record<string, string | number | boolean>,
      createdAt: r.created_at,
    }));

    const minStart = Math.min(...parsed.map((s) => s.startTimeMs));
    const maxEnd = Math.max(...parsed.map((s) => s.endTimeMs));
    const rootSpan = parsed.find((s) => !s.parentSpanId) ?? parsed[0]!;

    const byId = new Map(parsed.map((s) => [s.spanId, s]));
    const depthOf = (span: StoredSpan): number => {
      let depth = 0;
      let cur = span;
      const seen = new Set<string>();
      while (cur.parentSpanId && byId.has(cur.parentSpanId) && !seen.has(cur.spanId)) {
        seen.add(cur.spanId);
        depth += 1;
        cur = byId.get(cur.parentSpanId)!;
      }
      return depth;
    };

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let hasError = false;
    for (const span of parsed) {
      const inTok = Number(span.attributes['gen_ai.usage.input_tokens'] ?? 0);
      const outTok = Number(span.attributes['gen_ai.usage.output_tokens'] ?? 0);
      if (!Number.isNaN(inTok)) totalInputTokens += inTok;
      if (!Number.isNaN(outTok)) totalOutputTokens += outTok;
      if (span.statusCode === 'ERROR') hasError = true;
    }

    const agentName = String(
      rootSpan.attributes['gen_ai.agent.name'] ?? rootSpan.name.replace(/^invoke_agent\s+/, ''),
    );

    return {
      summary: {
        traceId,
        rootSpanName: rootSpan.name,
        agentName,
        startTimeMs: minStart,
        durationMs: Math.max(1, Math.round((maxEnd - minStart) * 100) / 100),
        spanCount: parsed.length,
        totalInputTokens,
        totalOutputTokens,
        hasError,
        createdAt: rootSpan.createdAt,
      },
      spans: parsed.map((span) => ({
        ...span,
        offsetMs: Math.max(0, Math.round((span.startTimeMs - minStart) * 100) / 100),
        depth: depthOf(span),
      })),
    };
  }

  clear(): void {
    this.db.exec('DELETE FROM otel_spans');
  }
}
