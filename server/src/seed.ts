import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { createUniversity } from './services/universities.js';

const config = loadConfig();
const db = openDatabase(config.DATABASE_PATH, './migrations');

const demos = [
  { id: 'moratuwa', name: 'University of Moratuwa', domain: 'mrt.ac.lk', enrollment_ceiling: 1000 },
  { id: 'peradeniya', name: 'University of Peradeniya', domain: 'pdn.ac.lk', enrollment_ceiling: 1500 },
  { id: 'colombo', name: 'University of Colombo', domain: 'cmb.ac.lk', enrollment_ceiling: 800 },
];

for (const u of demos) {
  createUniversity(db, { ...u, status: 'active' });
}

// Demo staff accounts for the M063 development login dropdown. Addresses are
// dev placeholders; the CIP-8 wallet flow registers real stake addresses.
const staffRoles = ['registrar', 'investigator', 'admin'] as const;
const findStaff = db.prepare('SELECT id FROM staff WHERE address = ?');
const insertStaff = db.prepare(
  `INSERT INTO staff (university_id, role, address, public_key_jwk, display_name)
   VALUES (?, ?, ?, NULL, ?)`,
);
const updateStaffName = db.prepare(
  'UPDATE staff SET display_name = COALESCE(display_name, ?) WHERE id = ?',
);
const roleName: Record<(typeof staffRoles)[number], string> = {
  registrar: 'Registrar',
  investigator: 'Investigator',
  admin: 'Administrator',
};
for (const u of demos) {
  for (const role of staffRoles) {
    const address = `dev-${role}-${u.id}`;
    const displayName = `Demo ${roleName[role]} — ${u.name}`;
    const existing = findStaff.get(address) as { id: number } | undefined;
    if (existing === undefined) {
      insertStaff.run(u.id, role, address, displayName);
    } else {
      updateStaffName.run(displayName, existing.id);
    }
  }
}

const ugcOfficers = [
  { address: 'dev-ugc-officer-1', displayName: 'Demo UGC Officer 1' },
  { address: 'dev-ugc-officer-2', displayName: 'Demo UGC Officer 2' },
  { address: 'dev-ugc-officer-3', displayName: 'Demo UGC Officer 3' },
];
for (const officer of ugcOfficers) {
  const existing = findStaff.get(officer.address) as { id: number } | undefined;
  if (existing === undefined) {
    db.prepare(
      `INSERT INTO staff (university_id, role, address, public_key_jwk, display_name)
       VALUES (NULL, 'ugc_officer', ?, NULL, ?)`,
    ).run(officer.address, officer.displayName);
  } else {
    updateStaffName.run(officer.displayName, existing.id);
  }
}

console.log('Seeded universities:', demos.map((u) => u.id).join(', '));
console.log(
  'Seeded demo staff accounts: registrar, investigator, admin per university; three UGC officers',
);
db.close();
