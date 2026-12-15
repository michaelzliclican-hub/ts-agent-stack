import { useEffect, useState } from 'react';
import { Database, Plug, RefreshCw, RotateCcw } from 'lucide-react';
import { api, type AgentRun, type Order, type RefundReceipt } from '../lib/api';
import { Badge, Button, Card, CardHeader } from '../components/ui/Primitives';

interface DurableRunsProps {
  runs: AgentRun[];
  onRefresh: () => void;
  onResetDemo: () => Promise<void>;
}

export function DurableRuns({ runs, onRefresh, onResetDemo }: DurableRunsProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [refunds, setRefunds] = useState<RefundReceipt[]>([]);
  const [mcpTools, setMcpTools] = useState<Array<{ name: string; description?: string }>>([]);
  const [resetting, setResetting] = useState(false);

  async function loadData() {
    const [ordRes, mcpRes] = await Promise.all([api.getOrders(), api.getMcpTools()]);
    setOrders(ordRes.orders);
    setRefunds(ordRes.refunds);
    setMcpTools(mcpRes.tools);
  }

  useEffect(() => {
    loadData().catch(() => {});
  }, [runs]);

  async function handleReset() {
    setResetting(true);
    try {
      await onResetDemo();
      await loadData();
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Seeded Orders (SQLite)"
            subtitle="Live e-commerce order state mutated by agent tools"
            action={
              <Button size="sm" variant="secondary" loading={resetting} onClick={handleReset}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Demo Data
              </Button>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Order</th>
                  <th className="px-4 py-2.5 font-medium">Item</th>
                  <th className="px-4 py-2.5 font-medium">Amount</th>
                  <th className="px-4 py-2.5 font-medium">Age</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {orders.map((o) => (
                  <tr key={o.orderId} className="hover:bg-[var(--bg-elevated)]">
                    <td className="px-4 py-2.5 font-mono font-semibold">#{o.orderId}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--text-primary)]">{o.itemName}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{o.customerName}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono">${o.amountUsd.toFixed(2)}</td>
                    <td className="px-4 py-2.5 font-mono">{o.purchasedDaysAgo}d</td>
                    <td className="px-4 py-2.5">
                      <Badge
                        tone={
                          o.status === 'refunded'
                            ? 'info'
                            : o.status === 'delivered'
                              ? 'success'
                              : 'neutral'
                        }
                      >
                        {o.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Idempotent Refund Ledger"
            subtitle="Unique idempotency keys prevent double-refunds on retries"
            action={
              <Button size="sm" variant="ghost" onClick={onRefresh}>
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Receipt</th>
                  <th className="px-4 py-2.5 font-medium">Order</th>
                  <th className="px-4 py-2.5 font-medium">Amount</th>
                  <th className="px-4 py-2.5 font-medium">Approved By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {refunds.map((r) => (
                  <tr key={r.refundId} className="hover:bg-[var(--bg-elevated)]">
                    <td className="px-4 py-2.5 font-mono text-[var(--accent-primary)]">
                      {r.refundId}
                    </td>
                    <td className="px-4 py-2.5 font-mono">#{r.orderId}</td>
                    <td className="px-4 py-2.5 font-mono">${r.amountUsd.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                      {r.approvedBy ?? 'auto'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Protocol Connectivity (MCP · A2A · AG-UI)"
          subtitle="Live registered MCP tools and interoperable agent endpoints"
          action={
            <Badge tone="success">
              <Plug className="h-3 w-3" />3 Protocols Active
            </Badge>
          }
        />
        <div className="grid gap-4 p-5 md:grid-cols-3">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              MCP Tool Server (@modelcontextprotocol/sdk)
            </div>
            <div className="mt-2 flex flex-col gap-1.5">
              {mcpTools.map((t) => (
                <div key={t.name} className="font-mono text-[11px] text-[var(--accent-primary)]">
                  • {t.name}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              A2A Protocol (Agent-to-Agent)
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] text-[var(--text-secondary)]">
              <div>GET /.well-known/agent.json</div>
              <div>POST /a2a (JSON-RPC 2.0 tasks/send)</div>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              AG-UI Protocol (Agent-User SSE)
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] text-[var(--text-secondary)]">
              <div>POST /api/ag-ui</div>
              <div>RUN_STARTED · TOOL_CALL_* · STATE_SNAPSHOT</div>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Persisted Agent Runs (Checkpointer)"
          subtitle={`${runs.length} runs persisted in SQLite`}
          action={
            <Badge tone="neutral">
              <Database className="h-3 w-3" />
              SQLite WAL
            </Badge>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Run ID</th>
                <th className="px-4 py-2.5 font-medium">Prompt</th>
                <th className="px-4 py-2.5 font-medium">Tools</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Model</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[var(--text-muted)]">
                    No runs recorded yet.
                  </td>
                </tr>
              ) : (
                runs.map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--bg-elevated)]">
                    <td className="px-4 py-2.5 font-mono">{r.id}</td>
                    <td className="max-w-xs truncate px-4 py-2.5">{r.userPrompt}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                      {r.toolEvents.map((t) => t.toolName).join(' → ') || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        tone={
                          r.status === 'completed'
                            ? 'success'
                            : r.status === 'awaiting_approval'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {r.status.replace(/_/g, ' ')}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{r.model}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
