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

  const result = items.map(item => {
    const pp = item.purchase_price || 0;
    const roi_pct = pp > 0 ? (item.revenue_earned / pp * 100) : null;
    const paid_off = pp > 0 && item.revenue_earned >= pp;
    const remaining = pp > 0 ? Math.max(0, pp - item.revenue_earned) : 0;
    return { ...item, roi_pct, paid_off, remaining };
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
