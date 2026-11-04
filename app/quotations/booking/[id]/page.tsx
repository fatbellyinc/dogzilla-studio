'use client';
import { use, useEffect, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatPHP, formatDate, fmt24, calcOT, OT_RATE, groupByDayDate, groupByCategory, categoryLabel, splitSharedEquipment, baseItemName } from '@/lib/utils';
import { Booking, BookingEquipment, Quotation, BookingDay, Payment, STUDIO_RATES, VAT_RATE, PAYMENT_ACCOUNTS, NO_DATE_SENTINEL, PACKAGE_INCLUSIONS_BY_NAME, EVENT_OT_STUDIO_RATE } from '@/lib/types';

function fullDayLabel(date: string) {
  if (date === NO_DATE_SENTINEL) return '📌 No date yet';
  return new Date(date + 'T00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
}
import ShareDocBar from '@/components/ShareDocBar';
import BackButton from '@/components/BackButton';
import * as XLSX from 'xlsx';

interface BookingDetail {
  booking: Booking;
  equipment: BookingEquipment[];
  quotation: Quotation | null;
  bookingDays: BookingDay[];
  payments: Payment[];
}

function DocView({ bookingId }: { bookingId: string }) {
  const params = useSearchParams();
  const isInvoice = params.get('invoice') === '1';
  const [data, setData] = useState<BookingDetail | null>(null);

  const loadData = useCallback(() => {
    fetch(`/api/bookings/${bookingId}`).then(r => r.json()).then(setData);
  }, [bookingId]);

  useEffect(() => { loadData(); }, [loadData]);

  // Filename convention for Save-as-PDF: Dogzilla_Quotation_<no>_<client>_<date>
  useEffect(() => {
    if (!data) return;
    const num = data.quotation?.quote_number || `DZB-${String(data.booking.id).padStart(4, '0')}`;
    const client = (data.booking.client_name || 'Client').replace(/[^a-zA-Z0-9]+/g, '-');
    document.title = `Dogzilla_Quotation_${num}_${client}_${data.booking.booking_date}`;
  }, [data]);

  if (!data) return <div className="p-8 text-gray-500">Loading...</div>;

  const { booking, equipment, quotation, bookingDays, payments } = data;
  const totalPaid = (payments || []).reduce((s, p) => s + p.amount, 0);
  const studioRate = STUDIO_RATES[booking.studio_rate];
  const vatExempt = !!booking.vat_exempt;
  const isMultiDay = bookingDays && bookingDays.length > 1;

  type Line = { code: string; desc: string; qty: number; unit: number; total: number; bold?: boolean; indent?: boolean; comp?: boolean; tbd?: boolean; disc?: number; isCategoryLabel?: boolean; isSection?: boolean; days?: number; inclusions?: readonly string[]; category?: string | null };
  const lines: Line[] = [];

  // Event-package inclusions (audio/lighting/crew/generator equipment, etc.) are informational,
  // not billable — they don't belong in the priced line-item table as ₱0 rows. Collected here
  // instead and rendered as a grouped bullet list right under the priced package rows.
  const EVT_CATEGORY_ORDER = ['evt_venue', 'evt_audio', 'evt_lighting', 'evt_dj', 'evt_led', 'evt_crew', 'evt_logistics', 'evt_generator'];
  const inclusionGroups = new Map<string, Map<string, number>>(); // category -> (item name -> qty), deduped

  // Overtime is computed per day from each day's own call/wrap times — a booking-level
  // call_time/wrap_time no longer applies once a booking has more than one day, since each
  // day can run different hours.
  let otHrs = 0;
  let otAmount = 0;

  // Equipment/add-ons/personnel with a day_date belong to that specific day, so they're shown
  // grouped right under that day's studio line — otherwise it's hard to tell which day rented
  // what on a multi-day booking.
  // Identical gear rented on several days prints once ('× N days') instead of repeating per day.
  const { rest: equipmentPerDay, shared: sharedEquipment } = isMultiDay
    ? splitSharedEquipment(equipment, bookingDays.map(d => d.date))
    : { rest: equipment, shared: [] as { label: string; items: BookingEquipment[] }[] };
  const equipmentByDay = groupByDayDate(equipmentPerDay);
  // A day whose own venue charge is carried by an event package's Venue line must show ₱0 on
  // its own heading, not the default studio rate — matches the server-side total calc in
  // recomputeBookingTotals (lib/booking-calc.ts), which already excludes these days from the
  // studio subtotal. Derived from the actual stored equipment, not the raw day.subtotal.
  const eventVenueDates = new Set(equipment.filter(e => e.category === 'evt_venue' && e.day_date).map(e => e.day_date));
  const hasDaylessEventVenue = equipment.some(e => e.category === 'evt_venue' && !e.day_date);
  if (hasDaylessEventVenue && bookingDays?.length) eventVenueDates.add(bookingDays[0].date);
  const rawGeneralEquipment = equipmentByDay.find(g => g.dayDate === null)?.items ?? [];
  // An event package added before a booking became multi-day keeps its rows tagged to no
  // specific day (day_date null) — that used to render as its own trailing "extra" section
  // after every real day's charges. Fold those rows into Day 1's listing instead of showing
  // them as a separate standalone block; genuinely day-less non-package items (a booking-wide
  // add-on, say) still land in the general bucket as before.
  const strayEventEquipment = rawGeneralEquipment.filter(e => e.category === 'package' || e.category?.startsWith('evt_'));
  const generalEquipment = rawGeneralEquipment.filter(e => !(e.category === 'package' || e.category?.startsWith('evt_')));
  const firstDayDate = bookingDays?.[0]?.date;
  const equipmentForDay = (date: string) => {
    const items = equipmentByDay.find(g => g.dayDate === date)?.items ?? [];
    return date === firstDayDate ? [...items, ...strayEventEquipment] : items;
  };

  function pushEquipmentLines(items: BookingEquipment[]) {
    // Event-package inclusions never show as table rows — pull them out into the bullet-list
    // groups below and leave only genuinely billable/priced items for the pricing table.
    const billable = items.filter(e => !e.category?.startsWith('evt_'));
    for (const e of items) {
      if (!e.category?.startsWith('evt_')) continue;
      const cat = e.category!;
      if (!inclusionGroups.has(cat)) inclusionGroups.set(cat, new Map());
      // Dedupe by name: the same package selected across multiple days (or a stray untagged
      // row folded in above) would otherwise list "Yamaha DM3 Digital Mixer" etc. once per
      // occurrence — every included item should appear exactly once in the consolidated list.
      const group = inclusionGroups.get(cat)!;
      if (!group.has(e.name)) group.set(e.name, e.quantity);
    }

    const catGroups = groupByCategory(billable);
    catGroups.forEach(catGroup => {
      if (catGroups.length > 1) {
        lines.push({ code: '', desc: categoryLabel(catGroup.category), qty: 0, unit: 0, total: 0, isCategoryLabel: true });
      }
      catGroup.items.forEach(e => {
        const comp = !!e.is_complimentary;
        const tbd = !comp && !!e.is_tbd;
        const disc = e.discount_pct || 0;
        const days = (e as { days?: number }).days ?? 1;
        const lineTotal = (comp || tbd) ? 0 : e.rate * e.quantity * days * (1 - disc / 100);
        lines.push({
          code: '',
          desc: e.name,
          qty: e.quantity,
          days,
          unit: e.rate,
          total: lineTotal,
          indent: true,
          comp,
          tbd,
          disc: disc > 0 ? disc : undefined,
          inclusions: PACKAGE_INCLUSIONS_BY_NAME[baseItemName(e.name)],
          category: e.category,
        });
      });
    });
  }

  // Per-day cost summary shown above the totals so the client sees what each day costs. Built from
  // the stored per-day rows (not the collapsed shared lines), so shared gear counts on every day it is used.
  const dayTotals: { label: string; amount: number }[] = [];
  const showDays = !!isMultiDay;
  const deferredDayEquipment: { index: number; date: string }[] = [];

  if (isMultiDay) {
    // Multi-day: show each day as a separate studio line, with that day's own OT and
    // equipment right under it
    bookingDays.forEach((d, i) => {
      const isEventVenueDay = eventVenueDates.has(d.date);
      const dayRate = STUDIO_RATES[d.studio_rate as keyof typeof STUDIO_RATES];
      const dayLabel = d.day_type === 'setup' ? '🔧 Set-Up Day' : d.day_type === 'cancelled' ? '🚫 Cancelled' : isEventVenueDay ? '🎪 Event Day' : '🎬 Shoot Day';
      const dateStr = fullDayLabel(d.date);
      const dayAmount = isEventVenueDay ? 0 : d.subtotal;
      lines.push({
        code: d.studio_rate.toUpperCase(),
        desc: `Day ${i + 1} — ${dayLabel} · ${dateStr}${isEventVenueDay ? '' : ` · ${dayRate?.label || d.studio_rate}`}`,
        qty: 1,
        unit: dayAmount,
        total: dayAmount,
        bold: true,
      });
      let dayOT = d.day_type === 'cancelled' ? { otHrs: 0, otAmount: 0, otRate: 0 } : calcOT(d.studio_rate, d.call_time || null, d.wrap_time || null);
      // Event overtime is billed at its own rate, separate from the regular studio OT rate.
      if (isEventVenueDay && dayOT.otHrs > 0) {
        dayOT = { ...dayOT, otRate: EVENT_OT_STUDIO_RATE, otAmount: dayOT.otHrs * EVENT_OT_STUDIO_RATE };
      }
      if (dayOT.otHrs > 0) {
        otHrs += dayOT.otHrs;
        otAmount += dayOT.otAmount;
        lines.push({
          code: 'OT',
          desc: `Overtime — Day ${i + 1} · ${dayOT.otHrs.toFixed(2)} hr${dayOT.otHrs > 1 ? 's' : ''} × ₱${dayOT.otRate.toLocaleString()}/hr (${fmt24(d.call_time!)} – ${fmt24(d.wrap_time!)})`,
          qty: 1, unit: dayOT.otAmount, total: dayOT.otAmount, indent: true,
        });
      }
      const dayEquipRows = [...equipment.filter(e => e.day_date === d.date), ...(i === 0 ? strayEventEquipment : [])];
      const dayEquipTotal = dayEquipRows.reduce((sum, e) => sum + ((e.is_complimentary || e.is_tbd) ? 0 : e.rate * e.quantity * (1 - (e.discount_pct || 0) / 100)), 0);
      dayTotals.push({ label: `Day ${i + 1} — ${dayLabel} · ${dateStr}`, amount: dayAmount + (dayOT.otHrs > 0 ? dayOT.otAmount : 0) + dayEquipTotal });
      // With shared gear, day rows stay compact and the equipment follows as its own blocks below.
      if (sharedEquipment.length) deferredDayEquipment.push({ index: i, date: d.date });
      else pushEquipmentLines(equipmentForDay(d.date));
    });
    for (const g of sharedEquipment) {
      lines.push({ code: '', desc: g.label, qty: 0, unit: 0, total: 0, isSection: true });
      pushEquipmentLines(g.items);
    }
    for (const { index, date } of deferredDayEquipment) {
      const rows = equipmentForDay(date);
      if (!rows.length) continue;
      lines.push({ code: '', desc: `Day ${index + 1} — additional equipment`, qty: 0, unit: 0, total: 0, isSection: true });
      pushEquipmentLines(rows);
    }
  } else if (booking.subtotal > 0) {
    // Single day — skipped entirely when subtotal is 0, which is how an event-package
    // booking is set up (the venue charge comes from the package's own Venue line, not
    // from a separate studio-rate line), so it doesn't show a confusing ₱0 studio row.
    lines.push({
      code: booking.studio_rate.toUpperCase(),
      desc: `Studio — ${studioRate.label}${booking.studio_rate === 'hourly' ? ` (${booking.hours} hrs × ${formatPHP(studioRate.price)}/hr)` : ''}`,
      qty: 1,
      unit: booking.subtotal,
      total: booking.subtotal,
      bold: true,
    });
  }

  // Multi-day already inserted each day's items above; only day-less (whole-booking) items
  // land here. Single-day bookings have no day grouping, so all equipment lands here.
  pushEquipmentLines(isMultiDay ? generalEquipment : equipment);

  // Discount on subtotal
  if (booking.discount_amount > 0) {
    lines.push({
      code: 'DISC',
      desc: `Discount ${booking.discount_type === 'percent' ? `(${booking.discount_value}%)` : '(fixed)'}`,
      qty: 1,
      unit: -booking.discount_amount,
      total: -booking.discount_amount,
    });
  }

  // OT — single-day only; multi-day OT is already added per-day above
  if (!isMultiDay) {
    const otCalc = calcOT(booking.studio_rate, booking.call_time, booking.wrap_time);
    otHrs = booking.overtime_hours || otCalc.otHrs;
    otAmount = booking.overtime_amount || otCalc.otAmount;
    if (otHrs > 0) {
      lines.push({
        code: 'OT',
        desc: `Overtime — ${otHrs.toFixed(2)} hr${otHrs > 1 ? 's' : ''} × ₱${OT_RATE.toLocaleString()}/hr${booking.call_time && booking.wrap_time ? ` (${fmt24(booking.call_time)} – ${fmt24(booking.wrap_time)})` : ''}`,
        qty: 1, unit: otAmount, total: otAmount,
      });
    }
  }

  // Recompute totals from line items — lines already include discount (negative) and OT
  // so this stays accurate when items or discounts are edited on the booking
  const subtotalExVAT = lines.reduce((s, l) => s + l.total, 0);
  const vatAmount = vatExempt ? 0 : subtotalExVAT * VAT_RATE;
  const totalIncVAT = subtotalExVAT + vatAmount;
  // Deposit is always exactly 50% of the computed VAT-inclusive total — never use
  // the stored booking.deposit_amount, which is pre-VAT and excludes OT / per-item discounts
  const depositAmount = booking.no_deposit ? 0 : totalIncVAT * 0.5;
  const balanceDue = totalIncVAT - depositAmount;
  // Withholding is the client's obligation to remit to BIR on our behalf at final settlement —
  // shown informationally here, doesn't touch the deposit math above.
  const withholding = !!booking.withholding_tax;
  const withholdingAmount = withholding ? totalIncVAT * (booking.withholding_rate / 100) : 0;
  const netAfterWithholding = totalIncVAT - withholdingAmount;
  // Regular price = full rate × qty (no per-item discounts, exclude the negative discount line)
  const regularPrice = lines.reduce((s, l) => s + (l.total >= 0 && !l.tbd ? l.qty * (l.days ?? 1) * l.unit : 0), 0);
  const totalSavings = regularPrice - subtotalExVAT;
  const savedInclVAT = totalSavings * (vatExempt ? 1 : 1 + VAT_RATE);

  const docNumber = quotation?.quote_number || `DZB-${String(booking.id).padStart(4, '0')}`;

  function exportWord() {
    const page = document.querySelector('.doc-page') as HTMLElement | null;
    if (!page) return;
    const html = page.innerHTML;
    const blob = new Blob(['﻿', `
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"/><title>${docNumber}</title>
<style>
  body { font-family: Arial, sans-serif; font-size: 11pt; color: #111; margin: 2cm; }
  table { border-collapse: collapse; width: 100%; }
  td, th { padding: 5px 8px; font-size: 10pt; }
  img { width: 70pt; height: 70pt; }
  .no-print { display: none; }
</style>
</head><body>${html}</body></html>`], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${document.title}.doc`; a.click();
    URL.revokeObjectURL(url);
  }

  function exportExcel() {
    const rows = [
      ['DOGZILLA STUDIO — QUOTATION', '', '', '', ''],
      [`Quote No: ${docNumber}`, '', 'Date:', formatDate(quotation?.created_at || new Date().toISOString()), ''],
      [`Client: ${booking.client_name}`, '', 'Booking #:', String(booking.id), ''],
      [`Shoot Date: ${formatDate(booking.booking_date)}`, '', '', '', ''],
      ['', '', '', '', ''],
      showDays ? ['Description', 'Qty', 'Days', 'Unit Price', 'Disc.', 'Amount'] : ['Description', 'Qty', 'Unit Price', 'Disc.', 'Amount'],
      ...lines.map(l => l.isCategoryLabel || l.isSection ? [`— ${l.desc} —`, '', '', '', ''] : [l.desc + (l.tbd ? ' (TBD)' : ''), l.qty, ...(showDays ? [l.days ?? ''] : []), l.comp || l.tbd ? 0 : l.unit, l.comp ? '100%' : l.disc ? `${l.disc}%` : '', l.comp || l.tbd ? 0 : l.total]),
      ['', '', '', '', ''],
      ...dayTotals.map(d => [`${d.label} — day total`, '', '', '', d.amount]),
      ['Regular Price', '', '', '', regularPrice],
      totalSavings > 0 ? ['Total Discount', '', '', '', -totalSavings] : null,
      ['Subtotal (VAT-exclusive)', '', '', '', subtotalExVAT],
      vatExempt ? ['No VAT', '', '', '', 0] : ['VAT 12%', '', '', '', vatAmount],
      [vatExempt ? 'TOTAL (No VAT)' : 'TOTAL (VAT-inclusive)', '', '', '', totalIncVAT],
      withholding ? [`Less: Withholding Tax (${booking.withholding_rate}%)`, '', '', '', -withholdingAmount] : null,
      withholding ? ['Net Amount Due', '', '', '', netAfterWithholding] : null,
      !booking.no_deposit ? ['50% Deposit Required', '', '', '', depositAmount] : null,
      !booking.no_deposit ? ['Balance Due on Shoot Day', '', '', '', balanceDue] : null,
    ].filter(Boolean).map(r => { const row = r as (string | number)[]; return showDays && row.length === 5 ? [row[0], row[1], '', row[2], row[3], row[4]] : row; });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = showDays ? [{ wch: 40 }, { wch: 6 }, { wch: 6 }, { wch: 14 }, { wch: 8 }, { wch: 14 }] : [{ wch: 40 }, { wch: 6 }, { wch: 14 }, { wch: 8 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Quotation');
    XLSX.writeFile(wb, `${document.title}.xlsx`);
  }

  return (
    <>
      <div className="doc-shell" style={{ background: '#d1d5db', minHeight: '100vh', padding: '32px 16px', display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
        <div className="doc-page" style={{ color: '#111', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '13px', background: 'white', width: '100%', maxWidth: '794px', boxShadow: '0 4px 24px rgba(0,0,0,0.18)' }}>

      {/* Header — kept together on page 1 */}
      <div className="doc-header doc-header-row" style={{ borderBottom: '3px solid #E32726', marginBottom: '24px', paddingBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Dogzilla Studio" style={{ width: '90px', height: '90px', objectFit: 'contain', display: 'block', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '26px', fontWeight: 900, letterSpacing: '-1px', color: '#E32726', lineHeight: 1 }}>DOGZILLA</div>
            <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '4px', color: '#888', marginTop: '2px' }}>STUDIO</div>
            <div style={{ fontSize: '11px', color: '#555', marginTop: '8px', lineHeight: '1.6' }}>
              <div>102 7th St, Grace Park, Caloocan City</div>
              <div>dogzillastudiorental@gmail.com · +63 939 933 8732</div>
              <div>www.dogzillafilms.com</div>
              <div style={{ fontWeight: 700, color: '#333', marginTop: '4px' }}>ALBERTO C. MONTERAS II - Prop.</div>
              <div>VAT Reg. TIN: 238-839-234-00001</div>
            </div>
          </div>
        </div>
        <div className="doc-header-right" style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '22px', fontWeight: 900, color: '#111', textTransform: 'uppercase' }}>
            {isInvoice ? 'Invoice' : 'Quotation'}
          </div>
          <div style={{ marginTop: '6px', color: '#555', lineHeight: '1.8', fontSize: '12px' }}>
            <div><strong>No.</strong> {docNumber}</div>
            <div><strong>Date:</strong> {formatDate(quotation?.created_at || new Date().toISOString())}</div>
            {!isInvoice && quotation?.valid_until && <div><strong>Valid Until:</strong> {formatDate(quotation.valid_until)}</div>}
            {!isInvoice && !quotation?.valid_until && <div><strong>Valid Until:</strong> 30 days from issue</div>}
          </div>
        </div>
      </div>

      {/* Client & Shoot */}
      <div className="doc-2col">
        <div>
          <div style={{ fontSize: '10px', fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '6px' }}>Bill To</div>
          <div style={{ fontWeight: 700, fontSize: '15px' }}>{booking.client_name}</div>
          {(booking as Booking & { client_company?: string }).client_company && (
            <div style={{ color: '#333', fontWeight: 600 }}>{(booking as Booking & { client_company?: string }).client_company}</div>
          )}
          {booking.production_house && <div style={{ color: '#555' }}>{booking.production_house}</div>}
          {booking.client_phone && <div style={{ color: '#555' }}>📞 {booking.client_phone}</div>}
          {booking.client_email && <div style={{ color: '#555' }}>✉ {booking.client_email}</div>}
          {booking.client_address && <div style={{ color: '#555' }}>{booking.client_address}</div>}
        </div>
        <div>
          <div style={{ fontSize: '10px', fontWeight: 700, color: '#888', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '6px' }}>Shoot Details</div>
          <div style={{ fontWeight: 700, fontSize: '15px' }}>
            {isMultiDay
              ? `${formatDate(booking.booking_date)} – ${formatDate(booking.end_date || booking.booking_date)} (${bookingDays.length} days)`
              : formatDate(booking.booking_date)}
          </div>
          {booking.shoot_type !== 'Equipment Rental' && <div style={{ color: '#555', marginTop: '2px' }}>Dogzilla Studio — Cyclorama</div>}
          {booking.call_time && (
            <div style={{ color: '#555', fontSize: '12px', marginTop: '3px' }}>
              Call: <strong>{fmt24(booking.call_time)}</strong>
              {booking.wrap_time && <> &nbsp;·&nbsp; Wrap: <strong>{fmt24(booking.wrap_time)}</strong></>}
            </div>
          )}
          {booking.project_name && <div style={{ color: '#333', fontWeight: 600, marginTop: '2px' }}>{booking.project_name}</div>}
          {booking.shoot_type && (
            <div style={{ marginTop: '4px' }}>
              <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: '#fee2e2', color: '#991b1b' }}>{booking.shoot_type}</span>
            </div>
          )}
          {isMultiDay && (
            <div style={{ marginTop: '6px', fontSize: '11px', color: '#555' }}>
              {bookingDays.map((d, i) => (
                <div key={d.id} style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '2px' }}>
                  <span style={{ fontWeight: 700, color: '#111' }}>Day {i + 1}</span>
                  <span style={{ color: d.day_type === 'setup' ? '#b45309' : d.day_type === 'cancelled' ? '#c2410c' : '#1d4ed8', fontWeight: 600, fontSize: '10px', background: d.day_type === 'setup' ? '#fef3c7' : d.day_type === 'cancelled' ? '#ffedd5' : '#dbeafe', padding: '1px 5px', borderRadius: '3px' }}>
                    {d.day_type === 'setup' ? '🔧 SET-UP' : d.day_type === 'cancelled' ? '🚫 CANCELLED' : '🎬 SHOOT'}
                  </span>
                  <span style={{ color: '#888' }}>{fullDayLabel(d.date)}</span>
                  {d.call_time && d.wrap_time && <span style={{ color: '#aaa' }}>· {fmt24(d.call_time)} – {fmt24(d.wrap_time)}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Line items table */}
      <div className="doc-table-scroll">
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '16px' }}>
        <thead>
          <tr style={{ background: '#0f0f0f', color: 'white' }}>
            <th style={{ textAlign: 'left', padding: '8px 10px', fontSize: '11px', fontWeight: 700 }}>Description</th>
            <th style={{ textAlign: 'center', padding: '8px 10px', fontSize: '11px', fontWeight: 700, width: '40px' }}>Qty</th>
            {showDays && <th style={{ textAlign: 'center', padding: '8px 10px', fontSize: '11px', fontWeight: 700, width: '44px' }}>Days</th>}
            <th style={{ textAlign: 'right', padding: '8px 10px', fontSize: '11px', fontWeight: 700, width: '90px' }}>Unit Price</th>
            <th style={{ textAlign: 'right', padding: '8px 10px', fontSize: '11px', fontWeight: 700, width: '60px' }}>Disc.</th>
            <th style={{ textAlign: 'right', padding: '8px 10px', fontSize: '11px', fontWeight: 700, width: '100px' }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            line.isSection ? (
              <tr key={i} style={{ background: '#e8e8e8', borderTop: '1px solid #ccc' }}>
                <td colSpan={showDays ? 6 : 5} style={{ padding: '7px 10px', fontSize: '12px', fontWeight: 800, color: '#111' }}>
                  {line.desc}
                </td>
              </tr>
            ) : line.isCategoryLabel ? (
              <tr key={i} style={{ background: '#f3f3f3' }}>
                <td colSpan={showDays ? 6 : 5} style={{ padding: '3px 10px 3px 22px', fontSize: '10px', fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {line.desc}
                </td>
              </tr>
            ) : (
            <tr key={i} style={{
              borderBottom: '1px solid #e5e5e5',
              background: line.bold ? '#f8f8f8' : i % 2 === 0 ? '#fff' : '#fafafa',
            }}>
              <td style={{ padding: '8px 10px', paddingLeft: line.indent ? '22px' : '10px' }}>
                <div style={{ fontWeight: line.bold ? 700 : 400 }}>{line.desc}</div>
                {line.comp && (
                  <span style={{ fontSize: '10px', background: '#dcfce7', color: '#166534', padding: '1px 5px', borderRadius: '3px', fontWeight: 700 }}>
                    {line.category?.startsWith('evt_') || line.category === 'package_item' ? 'INCLUDED IN PACKAGE' : 'COMPLIMENTARY'}
                  </span>
                )}
                {line.tbd && (
                  <span style={{ fontSize: '10px', background: '#dbeafe', color: '#1d4ed8', padding: '1px 5px', borderRadius: '3px', fontWeight: 700 }}>TBD</span>
                )}
                {line.inclusions && line.inclusions.length > 0 && (
                  <ul style={{ margin: '3px 0 0', padding: 0, listStyle: 'none', fontSize: '10px', color: '#777' }}>
                    {line.inclusions.map((inc, ii) => <li key={ii}>· {inc}</li>)}
                  </ul>
                )}
              </td>
              <td style={{ padding: '8px 10px', textAlign: 'center' }}>{line.qty}</td>
              {showDays && <td style={{ padding: '8px 10px', textAlign: 'center', color: '#555' }}>{line.days ?? ''}</td>}
              <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                {line.comp || line.tbd ? '—' : formatPHP(line.unit)}
              </td>
              <td style={{ padding: '8px 10px', textAlign: 'right', color: '#e07b00' }}>
                {line.comp ? '100%' : line.disc ? `${line.disc}%` : '—'}
              </td>
              <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: line.bold ? 700 : 600, color: line.total < 0 ? '#166534' : '#111' }}>
                {line.comp ? <span style={{ color: '#166534' }}>₱0</span> : line.tbd ? <span style={{ color: '#1d4ed8' }}>TBD</span> : formatPHP(line.total)}
              </td>
            </tr>
            )
          ))}
        </tbody>
      </table>
      </div>{/* end doc-table-scroll */}

      {/* Included Equipment & Services — event-package inclusions, shown as a clean bullet
          list under the priced Venue/Technical/Generator rows rather than as ₱0 table rows.
          The package price already represents the value of everything listed here. */}
      {inclusionGroups.size > 0 && (
        <div style={{ marginBottom: '16px', padding: '12px 14px', background: '#fafafa', border: '1px solid #eee', borderRadius: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', marginBottom: '8px' }}>
            Included Equipment &amp; Services
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 24px' }}>
            {EVT_CATEGORY_ORDER.filter(cat => inclusionGroups.has(cat)).map(cat => (
              <div key={cat} style={{ breakInside: 'avoid', marginBottom: '8px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#333', marginBottom: '2px' }}>{categoryLabel(cat)}</div>
                <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                  {[...inclusionGroups.get(cat)!.entries()].map(([name, qty], i) => (
                    <li key={i} style={{ fontSize: '11px', color: '#555', padding: '1px 0' }}>
                      {qty > 1 ? `${qty} × ` : ''}{name}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Totals */}
      <div className="doc-totals">
        <table style={{ borderCollapse: 'collapse', fontSize: '13px' }}>
          <tbody>
            {dayTotals.length > 1 && (
              <>
                <tr>
                  <td colSpan={2} style={{ padding: '4px 10px', color: '#555', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px' }}>Cost per day</td>
                </tr>
                {dayTotals.map(d => (
                  <tr key={d.label}>
                    <td style={{ padding: '3px 10px', color: '#555' }}>{d.label}</td>
                    <td style={{ padding: '3px 10px', textAlign: 'right', fontWeight: 600 }}>{formatPHP(d.amount)}</td>
                  </tr>
                ))}
              </>
            )}
            <tr style={dayTotals.length > 1 ? { borderTop: '1px solid #e5e5e5' } : undefined}>
              <td style={{ padding: '4px 10px', color: '#888' }}>Regular Price</td>
              <td style={{ padding: '4px 10px', textAlign: 'right', color: '#888', textDecoration: totalSavings > 0 ? 'line-through' : 'none' }}>{formatPHP(regularPrice)}</td>
            </tr>
            {totalSavings > 0 && (
              <tr style={{ background: '#f0fdf4' }}>
                <td style={{ padding: '4px 10px', color: '#166534', fontWeight: 700 }}>
                  Total Discount {booking.discount_type === 'percent' && booking.discount_amount > 0 ? `(${booking.discount_value}% off)` : booking.discount_type === 'fixed' && booking.discount_amount > 0 ? '(fixed discount)' : '(item discounts)'}
                </td>
                <td style={{ padding: '4px 10px', textAlign: 'right', color: '#166534', fontWeight: 700 }}>−{formatPHP(totalSavings)}</td>
              </tr>
            )}
            <tr style={{ borderTop: '1px solid #e5e5e5' }}>
              <td style={{ padding: '4px 10px', color: '#555' }}>Subtotal (VAT-exclusive)</td>
              <td style={{ padding: '4px 10px', textAlign: 'right', fontWeight: 500 }}>{formatPHP(subtotalExVAT)}</td>
            </tr>
            {vatExempt ? (
              <tr>
                <td style={{ padding: '4px 10px', color: '#1d4ed8' }}>No VAT</td>
                <td style={{ padding: '4px 10px', textAlign: 'right', color: '#1d4ed8' }}>₱0</td>
              </tr>
            ) : (
              <tr>
                <td style={{ padding: '4px 10px', color: '#555' }}>VAT 12% (TRAIN Law, RA 10963)</td>
                <td style={{ padding: '4px 10px', textAlign: 'right' }}>{formatPHP(vatAmount)}</td>
              </tr>
            )}
            <tr style={{ borderTop: '2px solid #E32726' }}>
              <td style={{ padding: '8px 10px', fontWeight: 700, fontSize: '15px' }}>{vatExempt ? 'TOTAL (No VAT)' : 'TOTAL (VAT-inclusive)'}</td>
              <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 900, fontSize: '15px', color: '#E32726' }}>{formatPHP(totalIncVAT)}</td>
            </tr>
            {totalSavings > 0 && (
              <tr style={{ background: '#f0fdf4' }}>
                <td style={{ padding: '6px 10px', color: '#166534', fontWeight: 700, textAlign: 'right' }}>
                  You saved <span style={{ fontWeight: 400 }}>(regular total <s>{formatPHP(totalIncVAT + savedInclVAT)}</s>)</span>
                </td>
                <td style={{ padding: '6px 10px', textAlign: 'right', color: '#166534', fontWeight: 900 }}>{formatPHP(savedInclVAT)}</td>
              </tr>
            )}
            {withholding && (
              <>
                <tr>
                  <td style={{ padding: '4px 10px', color: '#7c3aed' }}>Less: Withholding Tax ({booking.withholding_rate}%)</td>
                  <td style={{ padding: '4px 10px', textAlign: 'right', color: '#7c3aed' }}>−{formatPHP(withholdingAmount)}</td>
                </tr>
                <tr style={{ borderTop: '1px solid #e5e5e5' }}>
                  <td style={{ padding: '6px 10px', fontWeight: 700 }}>Net Amount Due</td>
                  <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 900, color: '#7c3aed' }}>{formatPHP(netAfterWithholding)}</td>
                </tr>
              </>
            )}
            {!booking.no_deposit && (
              <>
                <tr style={{ borderTop: '1px solid #e5e5e5' }}>
                  <td style={{ padding: '4px 10px', color: '#e07b00', fontWeight: 600 }}>50% Deposit (non-refundable)</td>
                  <td style={{ padding: '4px 10px', textAlign: 'right', color: '#e07b00', fontWeight: 600 }}>{formatPHP(depositAmount)}</td>
                </tr>
                <tr>
                  <td style={{ padding: '4px 10px', color: '#555' }}>Balance due on shoot day</td>
                  <td style={{ padding: '4px 10px', textAlign: 'right' }}>{formatPHP(balanceDue)}</td>
                </tr>
              </>
            )}
            {/* Actual payments received — deposit / partial payments */}
            {totalPaid > 0 && (
              <>
                <tr style={{ borderTop: '1px solid #e5e5e5' }}>
                  <td style={{ padding: '4px 10px', color: '#166534', fontWeight: 700 }}>✓ Paid to date</td>
                  <td style={{ padding: '4px 10px', textAlign: 'right', color: '#166534', fontWeight: 700 }}>−{formatPHP(totalPaid)}</td>
                </tr>
                <tr style={{ background: '#fef9c3' }}>
                  <td style={{ padding: '6px 10px', fontWeight: 900 }}>REMAINING BALANCE</td>
                  <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 900, color: totalIncVAT - totalPaid <= 0.01 ? '#166534' : '#E32726' }}>
                    {totalIncVAT - totalPaid <= 0.01 ? 'PAID IN FULL ✓' : formatPHP(totalIncVAT - totalPaid)}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Payment details */}
      <div style={{ background: '#f5f5f5', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
        <div style={{ fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: '#888', marginBottom: '8px' }}>Payment Details</div>
        <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ color: '#888', fontWeight: 600 }}>
              <th style={{ textAlign: 'left', padding: '2px 6px' }}>Bank / Channel</th>
              <th style={{ textAlign: 'left', padding: '2px 6px' }}>Account Name</th>
              <th style={{ textAlign: 'left', padding: '2px 6px' }}>Account Number</th>
            </tr>
          </thead>
          <tbody>
            {PAYMENT_ACCOUNTS.map((acc, i) => (
              <tr key={i}>
                <td style={{ padding: '3px 6px', fontWeight: 600 }}>{acc.bank}</td>
                <td style={{ padding: '3px 6px', color: '#333' }}>{acc.name}</td>
                <td style={{ padding: '3px 6px', color: '#333', fontWeight: 600, letterSpacing: '0.5px' }}>{acc.number}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ marginTop: '8px', fontSize: '11px', color: '#555' }}>
          Please make cheque/s payable to <strong>ALBERTO C. MONTERAS II</strong>.
        </div>
      </div>

      {/* Not Included — customized per booking in the app; this document only displays it */}
      {booking.not_included && (
        <div style={{ marginBottom: '16px', padding: '12px 14px', background: '#fafafa', border: '1px solid #eee', borderRadius: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', marginBottom: '6px' }}>Not Included</div>
          <ul style={{ margin: 0, paddingLeft: '18px' }}>
            {booking.not_included.split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => (
              <li key={i} style={{ fontSize: '11px', color: '#555', padding: '1px 0' }}>{l}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Notes — customized per booking in the app; this document only displays it */}
      {booking.notes && (
        <div style={{ marginBottom: '16px', padding: '12px 14px', background: '#fafafa', border: '1px solid #eee', borderRadius: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', marginBottom: '6px' }}>Notes</div>
          <ul style={{ margin: 0, paddingLeft: '18px' }}>
            {booking.notes.split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => (
              <li key={i} style={{ fontSize: '11px', color: '#555', padding: '1px 0' }}>{l}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Terms */}
      <div style={{ background: '#f9f9f9', borderRadius: '8px', padding: '14px', marginBottom: '20px' }}>
        <div style={{ fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: '#888', marginBottom: '8px' }}>Terms & Conditions</div>
        <div style={{ columns: 2, columnGap: '20px' }}>
          {[
            '50% non-refundable deposit required to confirm booking. Balance settled after shoot.',
            'Cancellation: 1-week notice required. Rescheduling: postponement fee applies within 1 month of original date.',
            'Equipment list must be submitted before production day.',
            'Client supplies generator. No-generator shoots: +₱850/hr electricity charge.',
            'Overtime billed at ₱3,500/hr. Egress begins at wrap; filming during egress billed as studio time.',
            'Clients are billed for any damage to facility or equipment during their session.',
            'Multi-day bookings: hours are fixed per date, non-transferable across days.',
            'Production meals must include studio staff. Prices VAT-exclusive; VAT applies per TRAIN Law (RA 10963).',
          ].map((t, i) => (
            <div key={i} style={{ fontSize: '11px', color: '#555', marginBottom: '4px', breakInside: 'avoid' }}>
              <span style={{ color: '#E32726', fontWeight: 700 }}>{String(i + 1).padStart(2, '0')} </span>{t}
            </div>
          ))}
        </div>
      </div>

      {/* Signature + footer — kept together at bottom of last page */}
      <div className="doc-footer">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '40px', marginTop: '10px' }}>
          <div>
            <div style={{ borderTop: '1px solid #ccc', paddingTop: '6px', fontSize: '11px', color: '#888' }}>
              <div style={{ fontWeight: 600, color: '#333' }}>Prepared by</div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/signature.jpg" alt="Signature" style={{ height: '40px', objectFit: 'contain', display: 'block', marginTop: '2px' }} />
              <div style={{ color: '#333' }}>Alberto Monteras II</div>
              <div>Dogzilla Studio Management</div>
            </div>
          </div>
          <div>
            <div style={{ borderTop: '1px solid #ccc', paddingTop: '6px', fontSize: '11px', color: '#888' }}>
              <div style={{ fontWeight: 600, color: '#333' }}>Confirmed & Accepted by</div>
              <div>Client / Authorized Signatory</div>
              <div style={{ marginTop: '4px' }}>Date: ____________________</div>
            </div>
          </div>
        </div>
        <div style={{ borderTop: '1px solid #e5e5e5', paddingTop: '8px', marginTop: '16px', textAlign: 'center', fontSize: '10px', color: '#aaa' }}>
          DOGZILLA STUDIO · dogzillastudiorental@gmail.com · +63 939 933 8732 · 102 7th St, Grace Park, Caloocan City · www.dogzillafilms.com
          <br />📘 facebook.com/dogzillastudioph · 📸 Instagram @dogzillastudioph
          <br />All rates VAT-exclusive. VAT (12%) applied per TRAIN Law, RA 10963.
          <br />© Alberto Monteras II · Dogzilla Films · All rights reserved.
        </div>
      </div>

        </div>{/* end doc-page */}
      </div>{/* end doc-shell */}

      {/* Buttons live outside the captured area */}
      <BackButton fallbackHref={`/bookings/${booking.id}`} />
      <ShareDocBar bookingId={booking.id} docType="quotation" clientName={booking.client_name || ''} clientPhone={booking.client_phone} clientEmail={booking.client_email} docNumber={docNumber} />
      <div className="no-print fixed bottom-0 left-0 right-0 md:bottom-6 md:left-auto md:right-6 flex gap-2 overflow-x-auto px-2 py-2 md:p-0 md:flex-wrap md:justify-end z-50" style={{ WebkitOverflowScrolling: 'touch' }}>
        <button onClick={loadData} className="shrink-0 bg-[#2a2a2a] text-white px-4 py-2.5 rounded-lg font-semibold shadow-xl hover:bg-[#3a3a3a] transition-colors text-sm">
          🔄 Refresh
        </button>
        <button onClick={exportExcel} className="shrink-0 bg-[#1d6f42] text-white px-4 py-2.5 rounded-lg font-semibold shadow-xl hover:bg-[#155c36] transition-colors text-sm">
          📊 Excel
        </button>
        <button onClick={exportWord} className="shrink-0 bg-[#2b579a] text-white px-4 py-2.5 rounded-lg font-semibold shadow-xl hover:bg-[#1e3f6f] transition-colors text-sm">
          📄 Word
        </button>
        <button onClick={() => window.print()} className="shrink-0 bg-[#E32726] text-white px-5 py-2.5 rounded-lg font-semibold shadow-xl hover:bg-[#c41f1e] transition-colors text-sm">
          🖨️ Print / PDF
        </button>
      </div>
    </>
  );
}

export default function QuotationByBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense fallback={<div className="p-8 text-gray-500">Loading...</div>}><DocView bookingId={id} /></Suspense>;
}
