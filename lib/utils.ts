// Groups line items (equipment, add-ons, personnel — anything carrying an optional day_date)
// by the day they belong to, so multi-day bookings can display "what's on Day 1" separately
// from "what's on Day 2" instead of one flat undifferentiated list. Dated groups come first in
// chronological order; items with no day_date (applies to the whole booking) come last.
export function groupByDayDate<T extends { day_date?: string | null }>(items: T[]): { dayDate: string | null; items: T[] }[] {
  const map = new Map<string | null, T[]>();
  for (const item of items) {
    const key = item.day_date || null;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  const dated = [...map.entries()]
    .filter((e): e is [string, T[]] => e[0] !== null)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dayDate, groupItems]) => ({ dayDate, items: groupItems }));
  const general = map.get(null);
  return general ? [...dated, { dayDate: null, items: general }] : dated;
}

// Category order + labels for grouping line items within a day — real equipment catalog
// categories first (camera, lighting, etc.), then the pseudo-categories for things that were
// never in the catalog (packages, add-ons, personnel, custom one-off items).
const CATEGORY_ORDER = [
  'package',
  'camera', 'lens', 'lighting', 'lighting_modifiers', 'strobe', 'lighting_old', 'grip', 'tripod', 'audio', 'monitor', 'rigging', 'misc', 'crew',
  'evt_venue', 'evt_audio', 'evt_lighting', 'evt_dj', 'evt_led', 'evt_crew', 'evt_logistics', 'evt_generator',
  'package_item', 'addon', 'manpower', 'custom', 'other',
];
const CATEGORY_LABELS_ALL: Record<string, string> = {
  camera: 'Camera Bodies', lens: 'Lenses', lighting: 'Lights — LED', lighting_modifiers: 'Lighting Modifiers',
  lighting_old: 'Lights — Old School', strobe: 'Strobe & Flash',
  grip: 'Grip', tripod: 'Tripods', audio: 'Audio', monitor: 'Monitors & Wireless', rigging: 'Camera/Rigging Accessories',
  misc: 'Miscellaneous', crew: 'Crew',
  package: 'Packages',
  evt_venue: 'Studio / Event Venue', evt_audio: 'Audio Equipment', evt_lighting: 'Lighting Equipment',
  evt_dj: 'DJ Equipment', evt_led: 'LED Wall / Video Equipment', evt_crew: 'Technical Crew',
  evt_logistics: 'Technical Logistics', evt_generator: 'Generator & Power Package',
  package_item: 'Included in Package', // legacy — kept so bookings created before this update still render
  addon: 'Upgrades', manpower: 'Personnel', custom: 'Custom Items', other: 'Other',
};
export function categoryLabel(key: string): string {
  return CATEGORY_LABELS_ALL[key] || key;
}

// Sub-groups line items by category (equipment catalog category for individual items, or a
// pseudo-category — package/addon/manpower/custom — for everything else) within whatever
// broader grouping (e.g. a single day) they already belong to.
export function groupByCategory<T extends { category?: string | null; item_type?: string }>(items: T[]): { category: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category || item.item_type || 'other';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  return [...map.entries()]
    .sort((a, b) => {
      const ai = CATEGORY_ORDER.indexOf(a[0]);
      const bi = CATEGORY_ORDER.indexOf(b[0]);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    })
    .map(([category, groupItems]) => ({ category, items: groupItems }));
}

export function formatPHP(amount: number): string {
  return '₱' + amount.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

export function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function formatDateShort(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

export const STUDIO_WHATSAPP = '+639399338732';

// Discount on a pre-discount subtotal. Fixed discounts are capped at the subtotal so a
// discount can never push the total negative.
export function calcDiscountAmount(subtotal: number, type: 'percent' | 'fixed' | null, value: number): number {
  if (!type || !value || value <= 0) return 0;
  if (type === 'percent') return subtotal * (value / 100);
  return Math.min(value, subtotal);
}

// Inverse of calcDiscountAmount — given the already-discounted (net) amount and the discount
// that produced it, recovers the pre-discount (list) price. Used to re-populate an editable
// "list price" field for an item whose stored amount is already net of its discount.
export function calcListPriceFromNet(net: number, type: 'percent' | 'fixed' | null, value: number): number {
  if (!type || !value || value <= 0) return net;
  if (type === 'percent') return value >= 100 ? net : net / (1 - value / 100);
  return net + value;
}

// Groups a project's Deliverables lines by duration, longest first (e.g. "60s 16:9" before
// "30s 9:16"), so the list reads in the order a client expects a spec sheet to be laid out.
// Lines with no leading duration (content types like "Music Video") sort after every duration
// line, keeping their original relative order.
export function sortDeliverables(lines: string[]): string[] {
  const durationOf = (line: string) => {
    const m = line.trim().match(/^(\d+)s\b/);
    return m ? Number(m[1]) : null;
  };
  return [...lines]
    .map((line, i) => ({ line, i, dur: durationOf(line) }))
    .sort((a, b) => {
      if (a.dur === null && b.dur === null) return a.i - b.i;
      if (a.dur === null) return 1;
      if (b.dur === null) return -1;
      return b.dur - a.dur || a.i - b.i;
    })
    .map(x => x.line);
}

// VAT-inclusive total from a VAT-exclusive subtotal, using the shared VAT_RATE from lib/types
// (TRAIN Law, RA 10963). VAT-exempt bookings owe no VAT.
export function calcVAT(subtotalExVAT: number, vatExempt: boolean, vatRate: number): { vatAmount: number; totalIncVAT: number } {
  const vatAmount = vatExempt ? 0 : subtotalExVAT * vatRate;
  return { vatAmount, totalIncVAT: subtotalExVAT + vatAmount };
}

// Format "HH:MM" 24hr to "H:MM AM/PM"
export function fmt24(time: string | null): string {
  if (!time) return '';
  const [hStr, mStr] = time.split(':');
  let h = parseInt(hStr, 10);
  const m = mStr || '00';
  const ampm = h < 12 ? 'AM' : 'PM';
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${m} ${ampm}`;
}

// OT rate per hour
export const OT_RATE = 3500;
export const SETUP_OT_RATE = 1500;

// Shoot hours included per rate type (before OT)
const SHOOT_HOURS: Record<string, number> = {
  setup: 14,         // "Up to 14 hours" — no free ingress/egress
  fullday: 14,       // "14-HOUR SHOOT" — plus 1hr free ingress + 1hr free egress
  event: 14,         // Same as full day
  hourly: 0,         // Pay per hour, no OT concept
  equipment_only: 0, // No studio time
};

// Free ingress + egress hours per rate (subtracted before OT)
const FREE_INGRESS_EGRESS: Record<string, number> = {
  setup: 0,          // No free ingress/egress for setup
  fullday: 2,        // +1hr free ingress +1hr free egress per rate card
  event: 2,
  hourly: 0,
  equipment_only: 0,
};

// Calculate duration in decimal hours between two "HH:MM" 24hr strings.
// dayOffset: explicit number of days between call date and wrap date (from wrap_date).
// When omitted, auto-detects overnight (wrap <= call → next day).
export function calcDuration(callTime: string, wrapTime: string, dayOffset?: number): number {
  const [ch, cm] = callTime.split(':').map(Number);
  const [wh, wm] = wrapTime.split(':').map(Number);
  const callMins = ch * 60 + cm;
  let wrapMins = wh * 60 + wm;
  if (dayOffset !== undefined && dayOffset > 0) wrapMins += dayOffset * 24 * 60;
  else if (wrapMins <= callMins) wrapMins += 24 * 60; // auto overnight
  return (wrapMins - callMins) / 60;
}

// Calculate OT hours:
// Total duration − free ingress/egress − included shoot hours = OT
// Example Full Day: 17hr total − 2hr (ingress+egress) − 14hr shoot = 1hr OT
export function calcOT(studioRate: string, callTime: string | null, wrapTime: string | null, dayOffset?: number): {
  durationHrs: number;
  ingressEgressHrs: number;
  shootHrs: number;
  includedShootHrs: number;
  otHrs: number;
  otAmount: number;
  otRate: number;
} {
  const zero = { durationHrs: 0, ingressEgressHrs: 0, shootHrs: 0, includedShootHrs: 0, otHrs: 0, otAmount: 0, otRate: OT_RATE };
  if (!callTime || !wrapTime) return zero;
  const shootIncluded = SHOOT_HOURS[studioRate] || 0;
  if (shootIncluded === 0) return zero;

  const durationHrs = calcDuration(callTime, wrapTime, dayOffset);
  const ingressEgressHrs = FREE_INGRESS_EGRESS[studioRate] || 0;
  const shootHrs = Math.max(0, durationHrs - ingressEgressHrs);
  const otHrs = Math.max(0, Math.round((shootHrs - shootIncluded) * 4) / 4); // nearest 15min

  const otRate = studioRate === 'setup' ? SETUP_OT_RATE : OT_RATE;
  return { durationHrs, ingressEgressHrs, shootHrs, includedShootHrs: shootIncluded, otHrs, otAmount: otHrs * otRate, otRate };
}

export function cn(...classes: (string | undefined | false | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

/** Internal cost for a supplier line quoted net of withholding tax: net x qty x days / (1 - pct). */
export function calcGrossedUp(netRate: number, qty: number, days: number, grossUpPct: number): number {
  const pct = Math.min(Math.max(grossUpPct || 0, 0), 90);
  return Math.round((netRate * Math.max(qty, 1) * Math.max(days, 1) / (1 - pct / 100)) * 100) / 100;
}

/** Item name without the day tag the editor appends ("— Day 1 — Nov 7" / "(Day 1 — Nov 7)") or a collapsed "(x/day × N days)" suffix. */
export function baseItemName(name: string): string {
  return name
    .replace(/\s*\([\d,]+\/day × \d+ days\)\s*$/, '')
    .replace(/\s*(?:—\s*Day \d+ — [A-Za-z]{3} \d{1,2}|\(Day \d+ — [A-Za-z]{3} \d{1,2}\))\s*$/, '')
    .trim();
}

/**
 * Collapses equipment rented on several shoot days with identical pricing into one line
 * (rate x days) so multi-day documents don't repeat the same list per day. Stored rows stay one
 * per day, so totals, availability and pull sheets are untouched. Items present on just one
 * day, event-package rows and day-less items are returned unchanged in `rest`.
 */
export function splitSharedEquipment<T extends {
  name: string; rate: number; quantity: number; discount_pct?: number | null; is_complimentary?: number | boolean | null;
  is_tbd?: number | boolean | null; category?: string | null; day_date?: string | null;
}>(items: T[], dayDates: string[]): { rest: T[]; shared: { label: string; items: (T & { days: number })[] }[] } {
  const eligible = (e: T) => !!e.day_date && dayDates.includes(e.day_date) && !e.category?.startsWith('evt_') && !/power consumption|electricity|14 hours|technical package|generator & power/i.test(e.name);
  const sig = (e: T) => [baseItemName(e.name), e.rate, e.quantity, e.discount_pct || 0, e.is_complimentary ? 1 : 0, e.is_tbd ? 1 : 0, e.category || ''].join('|');
  const bySig = new Map<string, T[]>();
  for (const e of items) if (eligible(e)) bySig.set(sig(e), [...(bySig.get(sig(e)) ?? []), e]);

  const sharedSigs = new Set<string>();
  const groups = new Map<string, (T & { days: number })[]>(); // dates key -> collapsed items
  for (const [s, rows] of bySig) {
    const dates = [...new Set(rows.map(r => r.day_date as string))].sort();
    if (dates.length < 2) continue;
    sharedSigs.add(s);
    const first = rows[0];
    // rate stays per day; consumers multiply by `days`
    const collapsed = { ...first, day_date: null, name: baseItemName(first.name), days: dates.length } as T & { days: number };
    const key = dates.join(',');
    groups.set(key, [...(groups.get(key) ?? []), collapsed]);
  }
  const rest = items.filter(e => !(eligible(e) && sharedSigs.has(sig(e))));
  const shared = [...groups.entries()].map(([key, groupItems]) => {
    const ds = key.split(',');
    const nums = ds.map(d => dayDates.indexOf(d) + 1);
    const short = ds.map(d => new Date(d + 'T00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }));
    return { label: `Equipment — Days ${nums.length === 2 ? nums.join(' & ') : nums.join(', ')} (${short.join(', ')})`, items: groupItems };
  });
  return { rest, shared };
}
