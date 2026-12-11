import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';

// Earnings are counted from COMPLETED bookings only (same rule as the P&L), optionally limited
// to one year (?year=2026). Free (complimentary) and TBD lines earn nothing; line discounts apply.
export async function GET(req: NextRequest) {
  const db = getDb();
  const yearParam = req.nextUrl.searchParams.get('year');
  const year = yearParam && /^\d{4}$/.test(yearParam) ? yearParam : null;

  const years = (db.prepare(`
    SELECT DISTINCT strftime('%Y', booking_date) as y FROM bookings
    WHERE status = 'completed' AND booking_date IS NOT NULL ORDER BY y DESC
  `).all() as { y: string }[]).map(r => r.y).filter(Boolean);

  // For each equipment item, calculate total revenue earned
  const items = db.prepare(`
    SELECT
      e.id, e.code, e.name, e.category, e.daily_rate, e.purchase_price,
      e.purchase_date, e.vendor, e.pre_studio, e.quantity,
      COALESCE(SUM(CASE WHEN b.id IS NOT NULL AND be.is_complimentary = 0 AND be.is_tbd = 0
        THEN be.rate * be.quantity * (1 - COALESCE(be.discount_pct, 0) / 100.0) ELSE 0 END), 0) as revenue_earned,
      COUNT(DISTINCT b.id) as times_rented
    FROM equipment e
    LEFT JOIN booking_equipment be ON be.equipment_id = e.id
      AND EXISTS (
        SELECT 1 FROM bookings bb WHERE bb.id = be.booking_id AND bb.status = 'completed'
          AND (? IS NULL OR strftime('%Y', COALESCE(be.day_date, bb.booking_date)) = ?)
      )
    LEFT JOIN bookings b ON b.id = be.booking_id
    WHERE e.active = 1
    GROUP BY e.id
    ORDER BY revenue_earned DESC
  `).all(year, year) as {
    id: number; code: string; name: string; category: string; daily_rate: number;
    purchase_price: number; purchase_date: string | null; vendor: string | null;
    pre_studio: number; quantity: number; revenue_earned: number; times_rented: number;
  }[];

  // Usage: how many units were out on each day the item was rented (free units still occupy gear).
  // One row per (item, booking, day) with the total quantity out, so the stats below describe
  // "on a day it was rented, how many of the units I own were used".
  const dayRows = db.prepare(`
    SELECT be.equipment_id as id, SUM(be.quantity) as out
    FROM booking_equipment be
    JOIN bookings b ON b.id = be.booking_id
    WHERE b.status = 'completed' AND be.equipment_id IS NOT NULL
      AND (? IS NULL OR strftime('%Y', COALESCE(be.day_date, b.booking_date)) = ?)
    GROUP BY be.equipment_id, be.booking_id, COALESCE(be.day_date, '')
  `).all(year, year) as { id: number; out: number }[];
  const usage = new Map<number, { days: number; sum: number; peak: number }>();
  for (const r of dayRows) {
    const u = usage.get(r.id) || { days: 0, sum: 0, peak: 0 };
    u.days += 1; u.sum += r.out; u.peak = Math.max(u.peak, r.out);
    usage.set(r.id, u);
  }

  const result = items.map(item => {
    const pp = item.purchase_price || 0;
    const roi_pct = pp > 0 ? (item.revenue_earned / pp * 100) : null;
    const paid_off = pp > 0 && item.revenue_earned >= pp;
    const remaining = pp > 0 ? Math.max(0, pp - item.revenue_earned) : 0;
    const u = usage.get(item.id);
    const owned = Math.max(1, item.quantity || 1);
    const rental_days = u?.days || 0;
    const avg_out = u ? u.sum / u.days : 0;
    const peak_out = u?.peak || 0;
    const utilisation_pct = u ? (avg_out / owned) * 100 : 0;
    return { ...item, roi_pct, paid_off, remaining, rental_days, avg_out, peak_out, utilisation_pct };
  });

  // Totals
  const totalInvestment = result.reduce((s, i) => s + (i.purchase_price || 0), 0);
  const totalRevenue = result.reduce((s, i) => s + i.revenue_earned, 0);
  const paidOff = result.filter(i => i.paid_off).length;

  // Earnings by source — from the totals each booking stores, so they add up to the booking total
  const src = db.prepare(`
    SELECT
      COUNT(*) as bookings,
      COALESCE(SUM(subtotal), 0) as studio,
      COALESCE(SUM(equipment_total), 0) as equipment,
      COALESCE(SUM(overtime_amount), 0) as overtime,
      COALESCE(SUM(discount_amount), 0) as discounts,
      COALESCE(SUM(total), 0) as total
    FROM bookings
    WHERE status = 'completed' AND (? IS NULL OR strftime('%Y', booking_date) = ?)
  `).get(year, year) as { bookings: number; studio: number; equipment: number; overtime: number; discounts: number; total: number };

  return NextResponse.json({ items: result, totalInvestment, totalRevenue, paidOff, sources: src, years, year });
}
