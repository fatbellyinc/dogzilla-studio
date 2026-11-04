import type { ProjectCategory } from './types';

// Standard line items from the production Cost Estimate (CE) template, in sheet order. Applying
// the template adds each one as an unpriced (TBC) line so nothing is forgotten at quote time.
export const CE_TEMPLATE: Record<ProjectCategory, string[]> = {
  pre_production: [
    'Meetings', 'Location Hunting & Ocular', 'Research Expenses', 'Workshop / Casting',
    'Location / Studio Charges & Permits (Test Shoots)', 'Pre-Lighting Personnel', 'Script Writer',
    'Animatics / Photomatics / Still-o-matics',
  ],
  production_personnel: [
    'Director', 'Executive Producer', 'Assistant Director', 'Director of Photography', 'Production Designer',
    'Broadcast Producer / Account Manager', 'Caster', 'Production Manager', 'Production Assistant', 'Location Manager',
    'Stylist', 'Hair & Make-Up Artist', 'Propsman & Asst', 'Line Producer', 'Storyboard Artist', 'Food Stylist & Asst',
    'Livesound Personnel', 'Choreographer', 'Baby Handler', 'Pediatrician', 'Photographer',
    'Camera Operator', 'Assistant Camera', 'Gaffer', 'Head Grip', 'Safety Officer / Marshall', 'Utility',
  ],
  raw_stock: ['USB for Release', 'Hard Drive (Shoot & Master Copy)', 'SD Cards'],
  storage_transmission: ['TVCXpress Transmission', 'IMD Transmission', 'Adstream Transmission'],
  equipment: [
    'Camera Rental (Lenses, Filters, Video Assist, Monitors)', 'Livesound Recording', 'Lighting Rental (Filters & Gels)',
    'Generator Rental', 'Pre-Light Equipment Rental', 'Special Equipment (Drone, Slider, etc.)',
    'Livestream, VTR & PA System', 'DIT', 'Other Equipment',
  ],
  set_props_location: [
    'PD / Set Design & Wardrobe Manpower', 'Rigs, Gadgets & Special Effects', 'Props (Rental & Purchase) & Set Dress-Up',
    'Costume (Rental & Purchase)', 'Product Label Mock-ups / Miniatures', 'PD Transportation',
    'Location Permits', 'Studio Rental',
  ],
  talents: ['Lead Talents', 'Support Talents', 'Acting Supports', 'Background Talents', 'Hand Talent', 'Body Double', 'DOLE Permit'],
  celebrity_entourage: ['Make-Up Artist', 'Hair Stylist', 'Wardrobe Stylist', 'Talent Coordinator', 'Body Double / Stand In', 'Wardrobe Budget'],
  food_transpo: [
    'Food', 'Transportation', 'Communications', 'Groceries & Supplies', 'Plane Fares', 'Accommodations',
    'Handcarry / Per Diem', 'Freight / Excess Baggage / Terminal Fees', 'Other Government Fees', 'Contingency / Other Misc.',
  ],
  sanitation: ['Antigen / PCR Testing', 'Sanitation Kit', 'Ambulance', 'Medic'],
  post_production: [
    'Digitizing / Full Post Editing', 'Offline Editing', 'Online (Editor, CG Team)', 'Color Grading',
    'Stock Footage', 'Additional Presentations', 'Dub Out / Release of Materials',
  ],
  soundtrack: ['Soundtrack Production'],
  rights_licensing: [
    'Voice-over Talent / Usage', 'Voice-over Recording / Studio', 'Original Music / Arrangement',
    'Music Master & Composition Rights', 'Animation / VFX Allowance', 'Stock, Artwork & Font Licenses',
  ],
  print_delivery: [
    'Dedicated Stills Equipment / Digital Technician', 'Stills Selects / Retouching', 'Print Layouts / Artwork Adaptations',
    'Digital Cutdowns / Ratios / Language Versions', 'Cinema Mastering / DCP / QC', 'Digital Masters / QC / Delivery',
  ],
  asc_permits: ['ASC Coordination / Submission Service', 'ASC Application / Review / Permit Allowance', 'ASC Print / Additional Version Allowance'],
  others: ['Insurance (Staff & Talents)', 'Portalets (incl. Caretakers)', 'Tents (incl. Caretakers)'],
};
