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
  const [saved, setSaved] = useState<number[] | null | undefined>(undefined);
  const [picked, setPicked] = useState<number[] | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    fetch(`/api/projects/${id}`).then(r => r.json()).then(d => { setProject(d.project); setCosts(d.costs || []); });
    fetch('/api/contacts').then(r => r.json()).then(setContacts);
    fetch(`/api/projects/${id}/crew-list`).then(r => r.json()).then(d => { setSaved(d.contact_ids); setPicked(d.contact_ids); });
  }, [id]);

  useEffect(() => {
    if (!project) return;
    const client = (project.client_name || project.name).replace(/[^a-zA-Z0-9]+/g, '-');
    document.title = `Dogzilla_CrewList_${project.name.replace(/[^a-zA-Z0-9]+/g, '-')}_${client}`;
  }, [project]);

  if (!project) return <div style={{ background: 'white', padding: '40px', fontFamily: 'Arial, Helvetica, sans-serif', textAlign: 'center', color: '#888' }}>Loading crew list...</div>;

  const crewContacts = contacts.filter(c => c.type === 'crew');
  // On the budget = a crew contact linked to a cost line, or (for lines typed by hand) a contact
  // whose name appears in the line's description, e.g. "Director - Treb Monteras".
  const budgetRoles = new Map<number, string[]>();
  const unmatched: string[] = [];
  for (const c of costs) {
    if (c.category !== 'production_personnel' && !c.contact_id) continue;
    let contact = c.contact_id ? crewContacts.find(ct => ct.id === c.contact_id) : undefined;
    if (!contact && !c.contact_id) {
      const d = c.description.toLowerCase();
      contact = crewContacts.find(ct => ct.name.trim().length > 2 && d.includes(ct.name.trim().toLowerCase()));
    }
    if (!contact) {
      if (c.category === 'production_personnel' && !c.contact_id && c.price_status !== 'excluded') unmatched.push(c.description);
      continue;
    }
    const role = contact.role || c.description;
    const list = budgetRoles.get(contact.id) ?? [];
    if (!list.includes(role)) list.push(role);
    budgetRoles.set(contact.id, list);
  }
  const selectedIds = picked ?? [...budgetRoles.keys()];
  const selectedSet = new Set(selectedIds);

  function savePick(next: number[]) {
    setPicked(next);
    fetch(`/api/projects/${id}/crew-list`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact_ids: next }) });
  }
  const toggle = (cid: number) => savePick(selectedSet.has(cid) ? selectedIds.filter(x => x !== cid) : [...selectedIds, cid]);

  const rows: Row[] = crewContacts.filter(c => selectedSet.has(c.id)).sort((a, b) => a.name.localeCompare(b.name))
    .map(c => ({ contact: c, roles: budgetRoles.get(c.id) ?? (c.role ? [c.role] : []) }));
  const missing = rows.filter(r => !r.contact.phone || !r.contact.birthday || !r.contact.beneficiary || !r.contact.beneficiary_birthday).length;
  const q = search.trim().toLowerCase();
  const pickerList = crewContacts.filter(c => !q || c.name.toLowerCase().includes(q) || (c.role || '').toLowerCase().includes(q))
    .sort((a, b) => Number(selectedSet.has(b.id)) - Number(selectedSet.has(a.id)) || a.name.localeCompare(b.name));
  const shoot = project.shoot_date ? (project.shoot_end_date && project.shoot_end_date !== project.shoot_date ? `${formatDate(project.shoot_date)} – ${formatDate(project.shoot_end_date)}` : formatDate(project.shoot_date)) : 'Date to be confirmed';

  const th = { padding: '7px 8px', textAlign: 'left' as const, fontSize: '10px', fontWeight: 700 };
  const td = { padding: '9px 8px', verticalAlign: 'top' as const };
  const blank = <span style={{ color: '#c33', fontStyle: 'italic' }}>— missing —</span>;

  return (
    <>
      <style>{'@media print { @page { size: A4 landscape; } }'}</style>
      <div className="no-print" style={{ background: '#d1d5db', padding: '24px 16px 0', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: '1080px', background: 'white', borderRadius: '8px', padding: '14px 16px', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '12px', color: '#111', boxShadow: '0 2px 10px rgba(0,0,0,0.12)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
            <strong style={{ fontSize: '13px' }}>Who is on this list? ({rows.length} selected)</strong>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search crew..." style={{ border: '1px solid #ccc', borderRadius: '4px', padding: '4px 8px', fontSize: '12px' }} />
            <button onClick={() => savePick([...budgetRoles.keys()])} style={{ border: '1px solid #ccc', borderRadius: '4px', padding: '4px 8px', fontSize: '11px', background: '#f5f5f5' }}>Select crew on budget ({budgetRoles.size})</button>
            <button onClick={() => savePick(crewContacts.map(c => c.id))} style={{ border: '1px solid #ccc', borderRadius: '4px', padding: '4px 8px', fontSize: '11px', background: '#f5f5f5' }}>Select all</button>
            <button onClick={() => savePick([])} style={{ border: '1px solid #ccc', borderRadius: '4px', padding: '4px 8px', fontSize: '11px', background: '#f5f5f5' }}>Clear</button>
            <a href="/contacts" target="_blank" style={{ marginLeft: 'auto', color: '#E32726', fontSize: '11px' }}>+ Add / edit crew in Contacts</a>
          </div>
          {saved === undefined ? <div style={{ color: '#888' }}>Loading...</div> : crewContacts.length === 0 ? (
            <div style={{ color: '#888' }}>No crew contacts yet - add them on the Contacts page.</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '4px 12px', maxHeight: '210px', overflowY: 'auto' }}>
              {pickerList.map(c => (
                <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 4px', borderRadius: '4px', cursor: 'pointer', background: selectedSet.has(c.id) ? '#fef2f2' : 'transparent' }}>
                  <input type="checkbox" checked={selectedSet.has(c.id)} onChange={() => toggle(c.id)} />
                  <span style={{ fontWeight: 600 }}>{c.name}</span>
                  <span style={{ color: '#888', fontSize: '10px' }}>{c.role || ''}</span>
                  {budgetRoles.has(c.id) && <span style={{ marginLeft: 'auto', fontSize: '9px', background: '#dcfce7', color: '#166534', padding: '1px 5px', borderRadius: '3px' }}>on budget</span>}
                </label>
              ))}
            </div>
          )}
          {unmatched.length > 0 && (
            <div style={{ marginTop: '8px', fontSize: '11px', color: '#92400e' }}>
              Budget lines not matched to a contact: {unmatched.join('; ')}. Add them in Contacts, then tick them here.
            </div>
          )}
        </div>
      </div>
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
              No crew selected yet - tick people in the box above.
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

          {missing > 0 && (
            <div className="no-print" style={{ marginTop: '14px', padding: '10px 12px', background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: '6px', fontSize: '11px', color: '#92400e' }}>
              {missing > 0 && <div>⚠ {missing} crew member{missing === 1 ? ' is' : 's are'} missing details — fill them in on the Contacts page, then reload this page.</div>}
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
