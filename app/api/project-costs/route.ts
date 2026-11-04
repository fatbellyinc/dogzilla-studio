import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { PRICE_STATUSES, PriceStatus } from '@/lib/types';

function normalizePricing(body: { price_status?: string; internal_cost?: unknown; client_cost?: unknown; net_rate?: unknown; gross_up_pct?: unknown }) {
  const status = (PRICE_STATUSES as readonly string[]).includes(body.price_status ?? '') ? body.price_status as PriceStatus : 'priced';
  const priced = status === 'priced';
  return {
    status,
    internal: priced ? Number(body.internal_cost) || 0 : 0,
    client: priced ? Number(body.client_cost) || 0 : 0,
    net: priced ? Number(body.net_rate) || 0 : 0,
    gross: priced ? Number(body.gross_up_pct) || 0 : 0,
  };
}

export async function POST(req: NextRequest) {
  const db = getDb();
  const body = await req.json();
  const { project_id, category, description, note, internal_cost, client_cost, contact_id, qty, discount_type, discount_value, cost_flow, days, price_status, net_rate, gross_up_pct } = body;
  if (!project_id || !category || !description) {
    return NextResponse.json({ error: 'project_id, category and description are required' }, { status: 400 });
  }
  const pr = normalizePricing(body);
  const { max } = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as max FROM project_costs WHERE project_id = ?').get(project_id) as { max: number };
  const result = db.prepare(`
    INSERT INTO project_costs (project_id, category, description, note, internal_cost, client_cost, sort_order, contact_id, qty, discount_type, discount_value, cost_flow, days, price_status, net_rate, gross_up_pct)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(project_id, category, description, note || null, pr.internal, pr.client, max + 1, contact_id || null, Number(qty) || 1, discount_type || null, Number(discount_value) || 0, cost_flow === 'internal' ? 'internal' : 'external', Number(days) || 1, pr.status, pr.net, pr.gross);
  return NextResponse.json(db.prepare('SELECT * FROM project_costs WHERE id = ?').get(result.lastInsertRowid), { status: 201 });
}
