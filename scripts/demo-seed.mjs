// Demo seed script - directly seeds data into the database
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';

const dbPath = process.env.DATABASE_PATH || './server/data/usafe.db';
const db = new Database(dbPath);

const UNIVERSITIES = ['moratuwa', 'peradeniya', 'colombo'];
const STUDENTS_PER_UNIV = 40;

const domains = {
  moratuwa: 'mrt.ac.lk',
  peradeniya: 'pdn.ac.lk',
  colombo: 'cmb.ac.lk',
};

function demoEmail(uniId, idx) {
  return `demo-student-${String(idx + 1).padStart(3, '0')}${domains[uniId]}`;
}

// Idempotency check
const existingComplaints = db.prepare('SELECT id FROM ml_complaints').all();
if (existingComplaints.length > 0) {
  console.log('Demo data already seeded.');
  db.close();
  process.exit(0);
}

console.log('=== U-Safe Demo Data Seed ===\n');

// Ensure 3 universities exist
for (const uniId of UNIVERSITIES) {
  const already = db.prepare('SELECT id FROM universities WHERE id = ?').get(uniId);
  if (!already) {
    const dMap = { moratuwa: 'mrt.ac.lk', peradeniya: 'pdn.ac.lk', colombo: 'cmb.ac.lk' };
    db.prepare('INSERT INTO universities (id, name, domain, enrollment_ceiling, status) VALUES (?, ?, ?, ?, ?)')
      .run(uniId, `University of ${uniId.charAt(0).toUpperCase() + uniId.slice(1)}`, dMap[uniId], 1000, 'active');
  }
}

// Import 40 demo roster entries per university
for (const uniId of UNIVERSITIES) {
  const d = domains[uniId];
  for (let i = 0; i < STUDENTS_PER_UNIV; i++) {
    const email = demoEmail(uniId, i);
    const hash = createHash('sha256').update('demo-email-hash-salt' + email).digest('hex');
    db.prepare('INSERT INTO roster (university_id, email_hash, eligible) VALUES (?, ?, 1)').run(uniId, hash);
  }
}

// Enroll the 40 new students
for (const uniId of UNIVERSITIES) {
  const d = domains[uniId];
  for (let i = 0; i < STUDENTS_PER_UNIV; i++) {
    const email = demoEmail(uniId, i);
    const hash = createHash('sha256').update('demo-email-hash-salt' + email).digest('hex');
    const row = db.prepare('SELECT id, enrolled_at FROM roster WHERE university_id = ? AND email_hash = ?').get(uniId, hash);
    if (row && row.id && !row.enrolled_at) {
      db.prepare('UPDATE roster SET enrolled_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    }
  }
}

// Create 12 complaints
// INSERT columns: id, university_id, category, urgency, staff_involved, owner_role, payload_hash, status, escalated, reopened, outcome_hash, support_count
const complaintConfigs = [
  { cat: 'verbal', urg: 'normal', status: 'not_started', esc: 0, out: false, rev: 0, sup: 0, outHash: null },
  { cat: 'cyber', urg: 'urgent', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 3, outHash: null },
  { cat: 'sexual', urg: 'normal', status: 'finished', esc: 0, out: true, rev: 0, sup: 5, outHash: 'outcome-hash-2' },
  { cat: 'cyber', urg: 'normal', status: 'not_started', esc: 1, out: false, rev: 0, sup: 1, outHash: null },
  { cat: 'financial', urg: 'urgent', status: 'pending_investigation', esc: 0, out: false, rev: 1, sup: 2, outHash: null },
  { cat: 'physical', urg: 'normal', status: 'not_started', esc: 0, out: false, rev: 0, sup: 7, outHash: null },
  { cat: 'verbal', urg: 'normal', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 4, outHash: null },
  { cat: 'cyber', urg: 'urgent', status: 'finished', esc: 0, out: true, rev: 0, sup: 0, outHash: 'outcome-hash-7' },
  { cat: 'financial', urg: 'normal', status: 'not_started', esc: 1, out: false, rev: 0, sup: 6, outHash: null },
  { cat: 'sexual', urg: 'urgent', status: 'pending_investigation', esc: 0, out: false, rev: 1, sup: 8, outHash: null },
  { cat: 'verbal', urg: 'normal', status: 'finished', esc: 0, out: false, rev: 0, sup: 2, outHash: 'outcome-hash-10' },
  { cat: 'cyber', urg: 'normal', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 9, outHash: null },
];

let complaintIdCounter = 1;

// INSERT with 12 columns
const insertSql = `
  INSERT INTO ml_complaints (id, university_id, category, urgency, staff_involved, owner_role, payload_hash, status, escalated, reopened, outcome_hash, support_count)
  VALUES (?, ?, ?, ?, ?, 'university', ?, ?, ?, ?, ?, 0)
`;

for (let uIdx = 0; uIdx < UNIVERSITIES.length; uIdx++) {
  const uniId = UNIVERSITIES[uIdx];
  for (let i = 0; i < 4; i++) {
    const cfg = complaintConfigs[i + uIdx * 4];
    const complaintId = `c-${String(complaintIdCounter).padStart(6, '0')}`;
    complaintIdCounter++;

    const payloadHash = createHash('sha256')
      .update(`[DEMO ${cfg.cat} ${i + uIdx * 4}] Fictional complaint for U-Safe demo.`)
      .digest('hex');

    db.prepare(insertSql).run(
      complaintId,
      uniId,
      cfg.cat,
      cfg.urg,
      cfg.staffInvolved ? 1 : 0,
      payloadHash,
      cfg.status,
      cfg.escalated,
      cfg.reopened,
      cfg.outHash,
      0 // support_count
    );

    if (cfg.sup > 0) {
      db.prepare('UPDATE ml_complaints SET support_count = support_count + ? WHERE id = ?').run(cfg.sup, complaintId);
    }
  }
}

console.log(`\nCreated ${complaintIdCounter - 1} complaints across ${UNIVERSITIES.length} universities`);

// Summary
const total = complaintIdCounter - 1;
const escCount = complaintConfigs.filter(c => c.escalated).length;
const finOutc = complaintConfigs.filter(c => c.outHash).length;
const stf = complaintConfigs.filter(c => c.staffInvolved).length;
const rpt = complaintConfigs.filter(c => c.reopened).length;

console.log(`\nSummary:`);
console.log(`  Total complaints: ${total}`);
console.log(`  Escalated (overdue): ${escCount}`);
console.log(`  Finished with outcome: ${finOutc}`);
console.log(`  Staff-involved: ${stf}`);
console.log(`  Reopened by UGC: ${rpt}`);

console.log('\nDemo seeding complete!');
db.close();
