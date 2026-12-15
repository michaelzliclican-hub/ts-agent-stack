import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { initOtelSchema } from '@ts-agent-stack/observability';
import type { AgentRun, Order, PendingApproval, RefundReceipt, RunStatus, SupportResolution, ToolEvent } from './schemas.js';

export const SEED_ORDERS: Order[] = [
  {
    orderId: '42',
    customerEmail: 'maya.lin@example.com',
    customerName: 'Maya Lin',
    itemName: 'Mechanical Keycap Set (PBT)',
    amountUsd: 34.99,
    status: 'delivered',
    purchasedDaysAgo: 7,
    vipTier: 'standard',
  },
  {
    orderId: '99',
    customerEmail: 'alex.rivera@example.com',
    customerName: 'Alex Rivera',
    itemName: 'Pro Ergonomic Split Keyboard',
    amountUsd: 240.0,
    status: 'delivered',
    purchasedDaysAgo: 12,
    vipTier: 'enterprise',
  },
  {
    orderId: '108',
    customerEmail: 'sam.patel@example.com',
    customerName: 'Sam Patel',
    itemName: 'USB-C 4K Docking Station',
    amountUsd: 89.0,
    status: 'delivered',
    purchasedDaysAgo: 47,
    vipTier: 'standard',
  },
  {
    orderId: '205',
    customerEmail: 'claire.cho@example.com',
    customerName: 'Claire Cho',
    itemName: 'Braided Thunderbolt Cable',
    amountUsd: 19.5,
    status: 'refunded',
    purchasedDaysAgo: 9,
    vipTier: 'pro',
  },
  {
    orderId: '312',
    customerEmail: 'devon.brooks@example.com',
    customerName: 'Devon Brooks',
    itemName: 'Studio Monitor Desk Arm',
    amountUsd: 129.0,
    status: 'shipped',
    purchasedDaysAgo: 3,
    vipTier: 'pro',
  },
];

export class AgentDatabase {
  public readonly db: Database.Database;

  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.initSchema();
    this.seedIfEmpty();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS orders (
        order_id TEXT PRIMARY KEY,
        customer_email TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        item_name TEXT NOT NULL,
        amount_usd REAL NOT NULL,
        status TEXT NOT NULL,
        purchased_days_ago INTEGER NOT NULL,
        vip_tier TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS refund_ledger (
        refund_id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        amount_usd REAL NOT NULL,
        status TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        approved_by TEXT,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_runs (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        status TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        user_prompt TEXT NOT NULL,
        assistant_reply TEXT,
        tool_events_json TEXT NOT NULL DEFAULT '[]',
        pending_approval_json TEXT,
        resolution_json TEXT,
        trace_id TEXT,
        reviewer_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_runs_created ON agent_runs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_runs_thread ON agent_runs(thread_id);
    `);

    initOtelSchema(this.db);
  }

  private seedIfEmpty(): void {
    const count = (this.db.prepare('SELECT COUNT(*) as c FROM orders').get() as { c: number }).c;
    if (count > 0) return;
    this.seedDemoData();
  }

  seedDemoData(): void {
    const insertOrder = this.db.prepare(`
      INSERT OR REPLACE INTO orders (
        order_id, customer_email, customer_name, item_name,
        amount_usd, status, purchased_days_ago, vip_tier
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const tx = this.db.transaction(() => {
      for (const o of SEED_ORDERS) {
        insertOrder.run(
          o.orderId,
          o.customerEmail,
          o.customerName,
          o.itemName,
          o.amountUsd,
          o.status,
          o.purchasedDaysAgo,
          o.vipTier,
        );
      }
      this.db
        .prepare(`
          INSERT OR IGNORE INTO refund_ledger (
            refund_id, order_id, amount_usd, status, idempotency_key, approved_by, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          'ref_seed_205',
          '205',
          19.5,
          'issued',
          'refund:order:205',
          'auto-policy',
          'Damaged cable on arrival',
          new Date(Date.now() - 86_400_000 * 2).toISOString(),
        );
    });
    tx();
  }

  resetDemoData(): void {
    this.db.exec('DELETE FROM refund_ledger; DELETE FROM orders; DELETE FROM agent_runs;');
    this.seedDemoData();
  }

  getOrder(orderId: string): Order | null {
    const cleanId = orderId.replace(/^#/, '').trim();
    const row = this.db
      .prepare('SELECT * FROM orders WHERE order_id = ?')
      .get(cleanId) as
      | {
          order_id: string;
          customer_email: string;
          customer_name: string;
          item_name: string;
          amount_usd: number;
          status: Order['status'];
          purchased_days_ago: number;
          vip_tier: Order['vipTier'];
        }
      | undefined;

    if (!row) return null;
    return {
      orderId: row.order_id,
      customerEmail: row.customer_email,
      customerName: row.customer_name,
      itemName: row.item_name,
      amountUsd: row.amount_usd,
      status: row.status,
      purchasedDaysAgo: row.purchased_days_ago,
      vipTier: row.vip_tier,
    };
  }

  listOrders(): Order[] {
    const rows = this.db
      .prepare('SELECT * FROM orders ORDER BY CAST(order_id AS INTEGER) ASC')
      .all() as Array<{
      order_id: string;
      customer_email: string;
      customer_name: string;
      item_name: string;
      amount_usd: number;
      status: Order['status'];
      purchased_days_ago: number;
      vip_tier: Order['vipTier'];
    }>;

    return rows.map((row) => ({
      orderId: row.order_id,
      customerEmail: row.customer_email,
      customerName: row.customer_name,
      itemName: row.item_name,
      amountUsd: row.amount_usd,
      status: row.status,
      purchasedDaysAgo: row.purchased_days_ago,
      vipTier: row.vip_tier,
    }));
  }

  findRefundByOrderId(orderId: string): RefundReceipt | null {
    const cleanId = orderId.replace(/^#/, '').trim();
    const row = this.db
      .prepare('SELECT * FROM refund_ledger WHERE order_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(cleanId) as
      | {
          refund_id: string;
          order_id: string;
          amount_usd: number;
          status: RefundReceipt['status'];
          idempotency_key: string;
          approved_by: string | null;
          reason: string;
          created_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      refundId: row.refund_id,
      orderId: row.order_id,
      amountUsd: row.amount_usd,
      status: row.status,
      idempotencyKey: row.idempotency_key,
      approvedBy: row.approved_by,
      reason: row.reason,
      createdAt: row.created_at,
    };
  }

  recordRefund(receipt: RefundReceipt): RefundReceipt {
    const existing = this.findRefundByOrderId(receipt.orderId);
    if (existing && existing.status === 'issued') {
      return {
        ...existing,
        status: 'already_refunded',
      };
    }

    const tx = this.db.transaction(() => {
      this.db
        .prepare(`
          INSERT INTO refund_ledger (
            refund_id, order_id, amount_usd, status, idempotency_key, approved_by, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          receipt.refundId,
          receipt.orderId,
          receipt.amountUsd,
          receipt.status,
          receipt.idempotencyKey,
          receipt.approvedBy,
          receipt.reason,
          receipt.createdAt,
        );

      if (receipt.status === 'issued') {
        this.db
          .prepare("UPDATE orders SET status = 'refunded' WHERE order_id = ?")
          .run(receipt.orderId);
      }
    });
    tx();
    return receipt;
  }

  listRefunds(): RefundReceipt[] {
    const rows = this.db
      .prepare('SELECT * FROM refund_ledger ORDER BY created_at DESC')
      .all() as Array<{
      refund_id: string;
      order_id: string;
      amount_usd: number;
      status: RefundReceipt['status'];
      idempotency_key: string;
      approved_by: string | null;
      reason: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      refundId: row.refund_id,
      orderId: row.order_id,
      amountUsd: row.amount_usd,
      status: row.status,
      idempotencyKey: row.idempotency_key,
      approvedBy: row.approved_by,
      reason: row.reason,
      createdAt: row.created_at,
    }));
  }

  saveRun(run: AgentRun): void {
    this.db
      .prepare(`
        INSERT OR REPLACE INTO agent_runs (
          id, thread_id, status, provider, model, user_prompt, assistant_reply,
          tool_events_json, pending_approval_json, resolution_json,
          trace_id, reviewer_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        run.id,
        run.threadId,
        run.status,
        run.provider,
        run.model,
        run.userPrompt,
        run.assistantReply,
        JSON.stringify(run.toolEvents),
        run.pendingApproval ? JSON.stringify(run.pendingApproval) : null,
        run.resolution ? JSON.stringify(run.resolution) : null,
        run.traceId,
        run.reviewerNote,
        run.createdAt,
        run.updatedAt,
      );
  }

  getRun(id: string): AgentRun | null {
    const row = this.db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(id) as
      | {
          id: string;
          thread_id: string;
          status: RunStatus;
          provider: string;
          model: string;
          user_prompt: string;
          assistant_reply: string | null;
          tool_events_json: string;
          pending_approval_json: string | null;
          resolution_json: string | null;
          trace_id: string | null;
          reviewer_note: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      id: row.id,
      threadId: row.thread_id,
      status: row.status,
      provider: row.provider,
      model: row.model,
      userPrompt: row.user_prompt,
      assistantReply: row.assistant_reply,
      toolEvents: JSON.parse(row.tool_events_json) as ToolEvent[],
      pendingApproval: row.pending_approval_json
        ? (JSON.parse(row.pending_approval_json) as PendingApproval)
        : null,
      resolution: row.resolution_json
        ? (JSON.parse(row.resolution_json) as SupportResolution)
        : null,
      traceId: row.trace_id,
      reviewerNote: row.reviewer_note,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listRuns(limit = 50): AgentRun[] {
    const rows = this.db
      .prepare('SELECT id FROM agent_runs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{ id: string }>;
    return rows.map((r) => this.getRun(r.id)).filter((r): r is AgentRun => r !== null);
  }

  close(): void {
    this.db.close();
  }
}
