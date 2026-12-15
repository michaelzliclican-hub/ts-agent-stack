import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Database,
  FlaskConical,
  Moon,
  Sun,
} from 'lucide-react';
import { api, type AgentRun, type HealthInfo } from './lib/api';
import { Badge, Button } from './components/ui/Primitives';
import { AgentStudio } from './views/AgentStudio';
import { TraceWaterfall } from './views/TraceWaterfall';
import { DurableRuns } from './views/DurableRuns';
import { EvalsDashboard } from './views/EvalsDashboard';

type NavTab = 'studio' | 'traces' | 'runs' | 'evals';

export function App() {
  const [tab, setTab] = useState<NavTab>('studio');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  async function refreshAll() {
    const [h, r] = await Promise.all([api.getHealth(), api.listRuns()]);
    setHealth(h);
    setRuns(r.runs);
  }

  useEffect(() => {
    refreshAll().catch(() => {});
  }, []);

  const pendingApprovals = runs.filter((r) => r.status === 'awaiting_approval').length;

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Bot; badge?: number }> = [
    { id: 'studio', label: 'Agent Studio', icon: Bot, badge: pendingApprovals || undefined },
    { id: 'traces', label: 'Trace Waterfall', icon: Activity },
    { id: 'runs', label: 'Durable Runs & Ledger', icon: Database },
    { id: 'evals', label: 'Evals & Thresholds', icon: FlaskConical },
  ];

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] md:flex">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-primary)] font-mono text-xs font-bold text-white">
            TS
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">TS Agent Stack</div>
            <div className="text-[11px] text-[var(--text-muted)]">Prototype → Production</div>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.badge ? <Badge tone="warning">{item.badge}</Badge> : null}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-4 text-[11px] text-[var(--text-muted)]">
          <div className="font-semibold text-[var(--text-secondary)]">5-Layer Stack Active</div>
          <ul className="mt-1.5 space-y-1 font-mono">
            <li>1. AI SDK 7 + MCP/A2A/AG-UI</li>
            <li>2. Zod 4 Standard Schema</li>
            <li>3. SQLite Checkpointer + HITL</li>
            <li>4. Vitest Trajectory + Evals</li>
            <li>5. OTel gen_ai.* + OTLP</li>
          </ul>
        </div>
      </aside>

      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold tracking-tight">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
            {health && (
              <Badge tone={health.activeProvider === 'mock' ? 'info' : 'success'}>
                {health.activeProvider} · {health.activeModel}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex gap-1 md:hidden">
              {navItems.map((n) => (
                <Button
                  key={n.id}
                  size="sm"
                  variant={tab === n.id ? 'primary' : 'ghost'}
                  onClick={() => setTab(n.id)}
                >
                  {n.label.split(' ')[0]}
                </Button>
              ))}
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {theme === 'dark' ? 'Light' : 'Dark'}
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6">
          {tab === 'studio' && (
            <AgentStudio
              runs={runs}
              onRunCreated={(run) => setRuns((prev) => [run, ...prev])}
              onRunUpdated={(updated) =>
                setRuns((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
              }
              onInspectTrace={(traceId) => {
                setSelectedTraceId(traceId);
                setTab('traces');
              }}
            />
          )}
          {tab === 'traces' && (
            <TraceWaterfall
              selectedTraceId={selectedTraceId}
              onSelectTrace={(id) => setSelectedTraceId(id)}
            />
          )}
          {tab === 'runs' && (
            <DurableRuns
              runs={runs}
              onRefresh={refreshAll}
              onResetDemo={async () => {
                await api.resetDemo();
                await refreshAll();
              }}
            />
          )}
          {tab === 'evals' && <EvalsDashboard />}
        </main>
      </div>
    </div>
  );
}
