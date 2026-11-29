'use client';
import { use, useEffect, useState } from 'react';
import { formatDate } from '@/lib/utils';
import { Project, ProjectCost, Contact } from '@/lib/types';
import CrewListDoc from '@/components/CrewListDoc';

export default function ProjectCrewListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [project, setProject] = useState<Project | null>(null);
  const [costs, setCosts] = useState<ProjectCost[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [saved, setSaved] = useState<number[] | null | undefined>(undefined);

  useEffect(() => {
    fetch(`/api/projects/${id}`).then(r => r.json()).then(d => { setProject(d.project); setCosts(d.costs || []); });
    fetch('/api/contacts').then(r => r.json()).then(setContacts);
    fetch(`/api/projects/${id}/crew-list`).then(r => r.json()).then(d => setSaved(d.contact_ids));
  }, [id]);

  if (!project) return <div style={{ background: 'white', padding: '40px', fontFamily: 'Arial, Helvetica, sans-serif', textAlign: 'center', color: '#888' }}>Loading crew list...</div>;

  // On the budget = a crew contact linked to a cost line, or (for lines typed by hand) a contact
  // whose name appears in the line's description, e.g. "Director - Treb Monteras".
  const crewContacts = contacts.filter(c => c.type === 'crew');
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
  const shoot = project.shoot_date ? (project.shoot_end_date && project.shoot_end_date !== project.shoot_date ? `${formatDate(project.shoot_date)} – ${formatDate(project.shoot_end_date)}` : formatDate(project.shoot_date)) : 'Date to be confirmed';
  const client = (project.client_name || project.name).replace(/[^a-zA-Z0-9]+/g, '-');

  return (
    <CrewListDoc
      docTitle={`Dogzilla_CrewList_${project.name.replace(/[^a-zA-Z0-9]+/g, '-')}_${client}`}
      title={project.name}
      detailLines={[
        ...(project.client_name ? [`${project.client_name}${project.client_company ? ` — ${project.client_company}` : ''}`] : []),
        `Shoot: ${shoot}`,
      ]}
      contacts={contacts} budgetRoles={budgetRoles} unmatched={unmatched} budgetLabel="on budget"
      savedIds={saved} saveUrl={`/api/projects/${id}/crew-list`} backHref={`/projects/${id}`}
    />
  );
}
