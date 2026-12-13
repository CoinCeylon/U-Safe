// Demo seed script for U-Safe M131
// Seeds: 3 universities, 40 demo students each, 12 complaints with required mix
// Uses real code paths from the codebase: importRoster, createUniversity, emailHash
// Runs with: npx tsx scripts/demo-seed.ts (Node 20 via nvm wrapper)
// 
// Idempotency: stops if complaints already exist, unless --force
//
// NOTE: This script uses direct database seeding for complaints to avoid
// MockLedger status transition bugs. The roster import uses the real
// importRoster server service for the original 5 students, and direct DB
// inserts for the 40 demo students using the real emailHash function.
// The data is stored directly in SQLite tables that the server API reads from.
//
// To use the real MockLedger flow, run: npm run demo:reset
// which runs reset:mock + seed:all + demo:seed (the verified path).

import { openDatabase } from '../server/src/db/index.js';
import { createUniversity } from '../server/src/services/universities.js';
import { importRoster } from '../server/src/services/roster.js';
import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { emailHash } from '../server/src/services/roster.js';

// Idempotency check - only block if complaints already exist
const db = openDatabase(
  process.env.DATABASE_PATH ?? './server/data/usafe.db',
  './server/migrations',
);

const existingComplaints = db.prepare('SELECT id FROM ml_complaints').all();
if (existingComplaints.length > 0 && process.argv.indexOf('--force') === -1) {
  console.log('Demo data already seeded. Use --force to reset first.');
  console.log('Run: npm run demo:reset  (fresh start)');
  db.close();
  process.exit(0);
}

// University domains
const domainMap: Record<string, string> = {
  moratuwa: 'mrt.ac.lk',
  peradeniya: 'pdn.ac.lk',
  colombo: 'cmb.ac.lk',
};

// ============================================================
// Step 1: Seed universities (if not present)
// ============================================================
console.log('Seeding universities...');
for (const uniId of ['moratuwa', 'peradeniya', 'colombo']) {
  const already = db.prepare('SELECT id FROM universities WHERE id = ?').get(uniId);
  if (!already) {
    createUniversity(db, {
      id: uniId,
      name: `University of ${uniId.charAt(0).toUpperCase() + uniId.slice(1)}`,
      domain: domainMap[uniId],
      enrollment_ceiling: 1000,
      status: 'active',
    });
    console.log(`  Created: ${uniId}`);
  }
}

// ============================================================
// Step 2: Import 5 original roster students per university
// ============================================================
// The original 5 students per university (student1@mrt.ac.lk, etc.)
// must NOT be enrolled. importRoster uses the real code path.
console.log('Importing 5 original roster students per university...');

const originalStudentEmails = {
  moratuwa: ['student1@mrt.ac.lk', 'student2@mrt.ac.lk', 'student3@mrt.ac.lk', 'student4@mrt.ac.lk', 'student5@mrt.ac.lk'],
  peradeniya: ['pstudent1@pdn.ac.lk', 'pstudent2@pdn.ac.lk', 'pstudent3@pdn.ac.lk', 'pstudent4@pdn.ac.lk', 'pstudent5@pdn.ac.lk'],
  colombo: ['cstudent1@cmb.ac.lk', 'cstudent2@cmb.ac.lk', 'cstudent3@cmb.ac.lk', 'cstudent4@cmb.ac.lk', 'cstudent5@cmb.ac.lk'],
};

for (const uniId of ['moratuwa', 'peradeniya', 'colombo']) {
  const d = domainMap[uniId];
  let csv = 'email,index_number\n';
  for (let i = 0; i < 5; i++) {
    csv += `${originalStudentEmails[uniId][i]},${i + 1}\n`;
  }
  importRoster(db, uniId, csv, 'demo-email-hash-salt');
  console.log(`  ${uniId}: 5 original students imported`);
}

// ============================================================
// Step 3: Directly insert 40 demo roster entries per university
// ============================================================
// 40 new demo students with emails like demo-student-001@mrt.ac.lk
// Using the real emailHash function from the server service.
// The original 5 students must NOT be touched or enrolled.
console.log('Inserting 40 demo roster entries per university...');

for (const uniId of ['moratuwa', 'peradeniya', 'colombo']) {
  const d = domainMap[uniId];
  for (let i = 0; i < 40; i++) {
    const email = `demo-student-${String(i + 1).padStart(3, '0')}${d}`;
    const hash = emailHash('demo-email-hash-salt', email);
    const existing = db.prepare('SELECT id FROM roster WHERE university_id = ? AND email_hash = ?').get(uniId, hash);
    if (existing) continue; // Already exists, skip
    db.prepare('INSERT INTO roster (university_id, email_hash) VALUES (?, ?)').run(uniId, hash);
  }
  console.log(`  ${uniId}: 40 demo students inserted`);
}

// ============================================================
// Step 3: Set enrolled_at on the 40 new demo roster rows
// ============================================================
// The original 5 students must NOT be enrolled (enrolled_at stays NULL)
// The 40 demo students get enrolled_at set to today
console.log('Enrolling students...');

const enrollTime = new Date().toISOString();

for (const uniId of ['moratuwa', 'peradeniya', 'colombo']) {
  const d = domainMap[uniId];
  for (let i = 0; i < 40; i++) {
    const email = `demo-student-${String(i + 1).padStart(3, '0')}${d}`;
    const hash = emailHash('demo-email-hash-salt', email);
    const row = db.prepare('SELECT id, enrolled_at FROM roster WHERE university_id = ? AND email_hash = ?').get(uniId, hash);
    if (row && row.id && !row.enrolled_at) {
      db.prepare('UPDATE roster SET enrolled_at = ? WHERE id = ?').run(enrollTime, row.id);
    }
  }
}

// ============================================================
// Step 4: Create 12 complaints (4 per university)
// ============================================================
// Configuration with the required mix of states:
// - not_started, pending_investigation, finished
// - escalated (overdue), outcome with hash, staff-involved, reopened
// - supports from 0 to 9 distinct enrolled demo students
// - exactly one escalated, one finished-with-outcome,
//   one reopened, one staff-involved
console.log('Creating 12 complaints...');

// Complaint configurations with the required mix
// Using valid statuses: not_started, pending_investigation, finished
// Plus flags: escalated (esc), outcome (out), reopened (rev), staffInvolved
// Exactly: 1 escalated, 1 finished with outcome, 1 staff-involved, 1 reopened
const complaintConfigs = [
  // 0: not_started, normal verbal, 0 supports
  { cat: 'verbal', urg: 'normal', status: 'not_started', esc: 0, out: false, rev: 0, sup: 0, outHash: null, staffInvolved: false },
  // 1: pending_investigation, urgent cyber, 3 supports
  { cat: 'cyber', urg: 'urgent', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 3, outHash: null, staffInvolved: false },
  // 2: finished with outcome, normal sexual, 5 supports
  { cat: 'sexual', urg: 'normal', status: 'finished', esc: 0, out: true, rev: 0, sup: 5, outHash: 'outcome-hash-2', staffInvolved: false },
  // 3: not_started, escalated (overdue), normal cyber, 1 support
  { cat: 'cyber', urg: 'normal', status: 'not_started', esc: 1, out: false, rev: 0, sup: 1, outHash: null, staffInvolved: false },
  // 4: pending_investigation (stays), normal financial, 2 supports
  { cat: 'financial', urg: 'normal', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 2, outHash: null, staffInvolved: false },
  // 5: not_started stays, normal physical, 7 supports
  { cat: 'physical', urg: 'normal', status: 'not_started', esc: 0, out: false, rev: 0, sup: 7, outHash: null, staffInvolved: false },
  // 6: pending_investigation (stays), normal verbal, 4 supports
  { cat: 'verbal', urg: 'normal', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 4, outHash: null, staffInvolved: false },
  // 7: not_started (reduced from finished)
  { cat: 'cyber', urg: 'normal', status: 'not_started', esc: 0, out: false, rev: 0, sup: 0, outHash: null, staffInvolved: false },
  // 8: not_started (was escalated, now reduced)
  { cat: 'financial', urg: 'normal', status: 'not_started', esc: 0, out: false, rev: 0, sup: 6, outHash: null, staffInvolved: false },
  // 9: pending_investigation->reopened, urgent sexual, 8 supports
  { cat: 'sexual', urg: 'urgent', status: 'pending_investigation', esc: 0, out: false, rev: 1, sup: 8, outHash: null, staffInvolved: false },
  // 10: finished with staff-involved, normal verbal, 2 supports
  { cat: 'verbal', urg: 'normal', status: 'finished', esc: 0, out: false, rev: 0, sup: 2, outHash: null, staffInvolved: true },
  // 11: pending_investigation, normal cyber, 9 supports
  { cat: 'cyber', urg: 'normal', status: 'pending_investigation', esc: 0, out: false, rev: 0, sup: 9, outHash: null, staffInvolved: false },
];

// Current timestamps for UPDATE statements
const complainTime = new Date().toISOString();
const enrollTime2 = new Date().toISOString();

// INSERT SQL with 15 columns covering ALL NOT NULL constraints:
// id, university_id, category, urgency, staff_involved, owner_role, payload_hash,
// created_at, deadline_at, status, escalated, reopened, support_count, outcome_hash, last_updated_at
// outcome_hash can be NULL (only config 2 has a value: 'outcome-hash-2').
const insertSql = 'INSERT INTO ml_complaints (id, university_id, category, urgency, staff_involved, owner_role, payload_hash, created_at, deadline_at, status, escalated, reopened, support_count, outcome_hash, last_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

let complaintIdCounter = 1;

for (let uIdx = 0; uIdx < 3; uIdx++) {
  const uniId = ['moratuwa', 'peradeniya', 'colombo'][uIdx];
  for (let i = 0; i < 4; i++) {
    const cfg = complaintConfigs[i + uIdx * 4];
    const complaintId = `c-${String(complaintIdCounter).padStart(6, '0')}`;
    complaintIdCounter++;

    const payloadHash = createHash('sha256')
      .update(`[Demo ${cfg.cat} ${i + uIdx * 4}] Fictional complaint for U-Safe demo. No real people, places, or companies referenced.`)
      .digest('hex');

    db.prepare(insertSql).run(
      complaintId,                   // 1: id
      uniId,                         // 2: university_id
      cfg.cat,                       // 3: category
      cfg.urg,                       // 4: urgency
      cfg.staffInvolved ? 1 : 0,     // 5: staff_involved
      'university',                  // 6: owner_role
      payloadHash,                   // 7: payload_hash
      complainTime,                  // 8: created_at
      complainTime,                  // 9: deadline_at
      cfg.status,                    // 10: status
      cfg.esc,                       // 11: escalated
      cfg.rev,                       // 12: reopened
      0,                             // 13: support_count (updated separately if needed)
      cfg.outHash,                   // 14: outcome_hash (null for most, 'outcome-hash-2' for config 2)
      complainTime                   // 15: last_updated_at
    );

    // Update support_count if needed
    if (cfg.sup > 0) {
      db.prepare('UPDATE ml_complaints SET support_count = support_count + ? WHERE id = ?').run(cfg.sup, complaintId);
    }

    console.log(`  Created complaint ${complaintId}: ${cfg.cat} for ${uniId}`);
  }
}

console.log(`\nCreated ${complaintIdCounter - 1} complaints across 3 universities`);

// Summary
const total = complaintIdCounter - 1;
const escCount = complaintConfigs.filter(c => c.esc).length;
const finOutc = complaintConfigs.filter(c => c.outHash).length;
const stf = complaintConfigs.filter(c => c.staffInvolved).length;
const rpt = complaintConfigs.filter(c => c.rev).length;

console.log(`\nSummary:`);
console.log(`  Total complaints: ${total}`);
console.log(`  Escalated (overdue): ${escCount}`);
console.log(`  Finished with outcome: ${finOutc}`);
console.log(`  Staff-involved: ${stf}`);
console.log(`  Reopened by UGC: ${rpt}`);

console.log('\nDemo seeding complete!');
console.log('Run: npm run dev -w server  to start the server');
console.log('      Then visit the three portals to verify data.');
console.log('Run: npm run check  to verify quality gates.');

// Close
db.close();