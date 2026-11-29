'use client';
import { use, useEffect, useState } from 'react';
import { formatDate, STUDIO_WHATSAPP } from '@/lib/utils';
import { Project, ProjectCost, Contact } from '@/lib/types';
import BackButton from '@/components/BackButton';

interface Row { contact: Contact; roles: string[] }

export default function CrewListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [project, setProject] = useState<Project | null>(null);
  const [costs, setCosts] = useState<ProjectCost[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);

  useEffect(() => {
    fetch(`/api/projects/${id}`).then(r => r.json()).then(d => { setProject(d.project); setCosts(d.costs || []); });
    fetch('/api/contacts').then(r => r.json()).then(setContacts);
  }, [id]);

  useEffect(() => {
    if (!project) return;
    const client = (project.client_name || project.name).replace(/[^a-zA-Z0-9]+/g, '-');
    document.title = `Dogzilla_CrewList_${project.name.replace(/[^a-zA-Z0-9]+/g, '-')}_${client}`;
  }, [project]);

  if (!project) return <div style={{ background: 'white', padding: '40px', fontFamily: 'Arial, Helvetica, sans-serif', textAlign: 'center', color: '#888' }}>Loading crew list...</div>;

  // Crew = every Personnel contact linked to a cost line on this project, once each (a person on
  // several lines is listed once with all their roles). Lines with no linked contact can't carry
  // insurance details, so they are counted separately below.
  const byContact = new Map<number, Row>();
  for (const c of costs) {
    if (!c.contact_id) continue;
    const contact = contacts.find(ct => ct.id === c.contact_id);
    if (!contact || contact.type !== 'crew') continue;
    const row = byContact.get(contact.id) ?? { contact, roles: [] };
    const role = contact.role || c.description;
    if (!row.roles.includes(role)) row.roles.push(role);
    byContact.set(contact.id, row);
  }
  const rows = [...byContact.values()].sort((a, b) => a.contact.name.localeCompare(b.contact.name));
  const missing = rows.filter(r => !r.contact.phone || !r.contact.birthday || !r.contact.beneficiary || !r.contact.beneficiary_birthday).length;
  const unlinked = costs.filter(c => c.category === 'production_personnel' && !c.contact_id && c.price_status !== 'excluded').length;
  const shoot = project.shoot_date ? (project.shoot_end_date && project.shoot_end_date !== project.shoot_date ? `${formatDate(project.shoot_date)} – ${formatDate(project.shoot_end_date)}` : formatDate(project.shoot_date)) : 'Date to be confirmed';

  const th = { padding: '7px 8px', textAlign: 'left' as const, fontSize: '10px', fontWeight: 700 };
  const td = { padding: '9px 8px', verticalAlign: 'top' as const };
  const blank = <span style={{ color: '#c33', fontStyle: 'italic' }}>— missing —</span>;

  return (
    <>
      <style>{'@media print { @page { size: A4 landscape; } }'}</style>
      <div className="doc-shell" style={{ background: '#d1d5db', minHeight: '100vh', padding: '32px 16px', display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
        <div className="doc-page" style={{ background: 'white', color: '#111', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '12px', width: '100%', maxWidth: '1080px', padding: '40px', boxShadow: '0 4px 24px rgba(0,0,0,0.18)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #E32726', paddingBottom: '12px', marginBottom: '14px' }}>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 900, color: '#E32726' }}>DOGZILLA FILMS</div>
              <div style={{ fontSize: '10px', color: '#888', letterSpacing: '2px' }}>CREW LIST — INSURANCE</div>
              <div style={{ fontSize: '10px', color: '#555', marginTop: '4px' }}>{STUDIO_WHATSAPP} · dogzillastudiorental@gmail.com</div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px' }}>
              <div style={{ fontWeight: 700, fontSize: '14px' }}>{project.name}</div>
              {project.client_name && <div style={{ color: '#555' }}>{project.client_name}{project.client_company ? ` — ${project.client_company}` : ''}</div>}
              <div style={{ color: '#555' }}>Shoot: {shoot}</div>
              <div style={{ color: '#888', marginTop: '2px' }}>Total crew: {rows.length}</div>
            </div>
          </div>

          {rows.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#888' }}>
              No Personnel contacts are linked to this project&apos;s cost lines yet. Pick crew from the contact list when adding Production Personnel lines.
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#0f0f0f', color: 'white' }}>
                  <th style={{ ...th, width: '26px' }}>#</th>
                  <th style={th}>Full Name</th>
                  <th style={th}>Role</th>
                  <th style={th}>Contact No.</th>
                  <th style={th}>Birthday</th>
                  <th style={th}>Beneficiary</th>
                  <th style={th}>Beneficiary Birthday</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ contact: c, roles }, i) => (
                  <tr key={c.id} style={{ borderBottom: '1px solid #e5e5e5', background: i % 2 ? '#fafafa' : 'white' }}>
                    <td style={{ ...td, color: '#888' }}>{i + 1}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{c.name}</td>
                    <td style={{ ...td, color: '#555' }}>{roles.join(', ')}</td>
                    <td style={td}>{c.phone || blank}</td>
                    <td style={td}>{c.birthday ? formatDate(c.birthday) : blank}</td>
                    <td style={td}>{c.beneficiary || blank}</td>
                    <td style={td}>{c.beneficiary_birthday ? formatDate(c.beneficiary_birthday) : blank}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {(missing > 0 || unlinked > 0) && (
            <div className="no-print" style={{ marginTop: '14px', padding: '10px 12px', background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: '6px', fontSize: '11px', color: '#92400e' }}>
              {missing > 0 && <div>⚠ {missing} crew member{missing === 1 ? ' is' : 's are'} missing details — fill them in on the Contacts page, then reload this page.</div>}
              {unlinked > 0 && <div>⚠ {unlinked} Production Personnel line{unlinked === 1 ? ' is' : 's are'} not linked to a contact, so {unlinked === 1 ? 'it is' : 'they are'} not listed here.</div>}
            </div>
          )}

          <div style={{ marginTop: '18px', fontSize: '9px', color: '#aaa' }}>
            Confidential — personal information provided for insurance coverage of this production only. © Alberto Monteras II · Dogzilla Films
          </div>
        </div>
      </div>

      <BackButton fallbackHref={`/projects/${id}`} />
      <button onClick={() => window.print()} className="no-print fixed bottom-0 left-0 right-0 md:bottom-6 md:left-auto md:right-6 bg-[#E32726] text-white px-5 py-2.5 md:rounded-lg font-semibold shadow-xl text-sm text-center z-50">
        🖨️ Print / Save as PDF
      </button>
    </>
  );
}
