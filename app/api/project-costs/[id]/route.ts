import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { PRICE_STATUSES, PriceStatus } from '@/lib/types';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  const { id } = await params;
  const body = await req.json();
  const { category, description, note, internal_cost, client_cost, contact_id, qty, discount_type, discount_value, cost_flow, days, price_status, net_rate, gross_up_pct } = body;
  const status = (PRICE_STATUSES as readonly string[]).includes(price_status) ? price_status as PriceStatus : 'priced';
  const priced = status === 'priced';
  db.prepare(`
    UPDATE project_costs SET category = ?, description = ?, note = ?, internal_cost = ?, client_cost = ?, contact_id = ?, qty = ?, discount_type = ?, discount_value = ?, cost_flow = ?, days = ?, price_status = ?, net_rate = ?, gross_up_pct = ? WHERE id = ?
  `).run(category, description, note || null, priced ? Number(internal_cost) || 0 : 0, priced ? Number(client_cost) || 0 : 0, contact_id || null, Number(qty) || 1, discount_type || null, Number(discount_value) || 0, cost_flow === 'internal' ? 'internal' : 'external', Number(days) || 1, status, priced ? Number(net_rate) || 0 : 0, priced ? Number(gross_up_pct) || 0 : 0, id);
  return NextResponse.json(db.prepare('SELECT * FROM project_costs WHERE id = ?').get(id));
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  const { id } = await params;
  db.prepare('DELETE FROM project_costs WHERE id = ?').run(id);
  return NextResponse.json({ ok: true });
}
