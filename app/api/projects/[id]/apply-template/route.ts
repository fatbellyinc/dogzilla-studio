import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { CE_TEMPLATE } from '@/lib/ce-template';
import { PROJECT_CATEGORIES } from '@/lib/types';

export async function POST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  const { id } = await params;
  if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const existing = new Set(
    (db.prepare('SELECT category, description FROM project_costs WHERE project_id = ?').all(id) as { category: string; description: string }[])
      .map(r => `${r.category}|${r.description.trim().toLowerCase()}`),
  );
  let { max } = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as max FROM project_costs WHERE project_id = ?').get(id) as { max: number };
  const ins = db.prepare(`
    INSERT INTO project_costs (project_id, category, description, internal_cost, client_cost, sort_order, price_status)
    VALUES (?, ?, ?, 0, 0, ?, 'unpriced')
  `);
  let added = 0;
  db.transaction(() => {
    for (const cat of PROJECT_CATEGORIES) {
      for (const desc of CE_TEMPLATE[cat]) {
        if (existing.has(`${cat}|${desc.toLowerCase()}`)) continue;
        ins.run(id, cat, desc, ++max);
        added++;
      }
    }
  })();
  return NextResponse.json({ added });
}
