import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';

// crew_list is a JSON array of contact ids ticked for this booking's insurance list; null means
// "never customised", and the page falls back to the crew already assigned to the booking.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  const { id } = await params;
  const row = db.prepare('SELECT crew_list FROM bookings WHERE id = ?').get(id) as { crew_list: string | null } | undefined;
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ contact_ids: row.crew_list ? JSON.parse(row.crew_list) : null });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  const { id } = await params;
  const { contact_ids } = await req.json();
  const value = Array.isArray(contact_ids) ? JSON.stringify(contact_ids.map(Number).filter(Number.isFinite)) : null;
  db.prepare('UPDATE bookings SET crew_list = ? WHERE id = ?').run(value, id);
  return NextResponse.json({ ok: true });
}
