'use client';
import { use, useEffect, useState } from 'react';
import { formatDate } from '@/lib/utils';
import { Contact } from '@/lib/types';
import CrewListDoc from '@/components/CrewListDoc';

interface BookingInfo { booking_date: string; end_date?: string | null; client_name: string; client_company?: string | null; project_name?: string | null }
interface BookingCrew { id: number; name: string; role: string }

export default function BookingCrewListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [booking, setBooking] = useState<BookingInfo | null>(null);
  const [crew, setCrew] = useState<BookingCrew[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [saved, setSaved] = useState<number[] | null | undefined>(undefined);

  useEffect(() => {
    fetch(`/api/bookings/${id}`).then(r => r.json()).then(d => setBooking(d.booking));
    fetch(`/api/bookings/${id}/crew`).then(r => r.json()).then(setCrew);
    fetch('/api/contacts').then(r => r.json()).then(setContacts);
    fetch(`/api/bookings/${id}/crew-list`).then(r => r.json()).then(d => setSaved(d.contact_ids));
  }, [id]);

  if (!booking) return <div style={{ background: 'white', padding: '40px', fontFamily: 'Arial, Helvetica, sans-serif', textAlign: 'center', color: '#888' }}>Loading crew list...</div>;

  // Crew already assigned to the booking are matched to Contacts by name.
  const crewContacts = contacts.filter(c => c.type === 'crew');
  const budgetRoles = new Map<number, string[]>();
  const unmatched: string[] = [];
  for (const m of crew) {
    const contact = crewContacts.find(c => c.name.trim().toLowerCase() === m.name.trim().toLowerCase());
    if (!contact) { unmatched.push(`${m.name} (${m.role})`); continue; }
    const list = budgetRoles.get(contact.id) ?? [];
    if (!list.includes(m.role)) list.push(m.role);
    budgetRoles.set(contact.id, list);
  }
  const when = booking.end_date && booking.end_date !== booking.booking_date ? `${formatDate(booking.booking_date)} – ${formatDate(booking.end_date)}` : formatDate(booking.booking_date);
  const client = (booking.client_name || 'Client').replace(/[^a-zA-Z0-9]+/g, '-');

  return (
    <CrewListDoc
      docTitle={`Dogzilla_CrewList_${client}_${booking.booking_date}`}
      title={booking.project_name || booking.client_name}
      detailLines={[
        `${booking.client_name}${booking.client_company ? ` — ${booking.client_company}` : ''}`,
        `Shoot: ${when}`,
      ]}
      contacts={contacts} budgetRoles={budgetRoles} unmatched={unmatched} budgetLabel="assigned"
      savedIds={saved} saveUrl={`/api/bookings/${id}/crew-list`} backHref={`/bookings/${id}`}
    />
  );
}
