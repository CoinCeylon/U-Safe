import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/index.js';
import { createAnchorRepository } from './anchors.js';
import { reconcileAnchors } from './reconcile.js';
import { filingAnchorHash, statusAnchorHash } from './anchorHash.js';

const setup = () => {
  const db = openDatabase(':memory:', './server/migrations');
  return db;
};

describe('reconcileAnchors (M115)', () => {
  it('reports missing anchor when anchor row is deleted', async () => {
    const db = setup();
    const now = new Date().toISOString();
    db.prepare(`INSERT OR IGNORE INTO universities (id, name, domain, enrollment_ceiling, status) VALUES ('u1','U','u.edu',1000,'active')`).run();
    db.prepare(`DELETE FROM anchors`).run();
    db.prepare(`DELETE FROM ml_history`).run();
    db.prepare(`DELETE FROM ml_complaints`).run();
    db.prepare(`INSERT INTO ml_complaints (id, university_id, category, urgency, staff_involved, owner_role, payload_hash, payload_locator, created_at, deadline_at, status, escalated, reopened, support_count, outcome_hash, last_updated_at)
      VALUES ('c1','u1','verbal','normal',0,'university',?,NULL,?,?, 'not_started',0,0,0,NULL,?)`)
      .run('ab'.repeat(32), now, new Date(Date.now()+3600000).toISOString(), now);
    db.prepare(`INSERT INTO ml_history (complaint_id,status,at,actor_role,note_hash) VALUES ('c1','not_started',?,'student',NULL)`).run(now);

    const repo = createAnchorRepository(db, () => 1000);
    const filing = await filingAnchorHash('c1', 'ab'.repeat(32));
    repo.enqueueAnchor({ kind: 'filing', refHash: filing });
    const status = await statusAnchorHash('c1', 'not_started', 0);
    repo.enqueueAnchor({ kind: 'status', refHash: status });

    const ok = await reconcileAnchors(db, 1000);
    expect(ok.summary.missing).toBe(0);
    expect(ok.anchoringConfigured).toBe(true);

    db.prepare(`DELETE FROM anchors WHERE kind='filing' AND ref_hash=?`).run(filing);
    const missing = await reconcileAnchors(db, 1000);
    expect(missing.ok).toBe(false);
    expect(missing.summary.missing).toBeGreaterThan(0);
    expect(missing.issues.some((i) => i.kind === 'missing' && i.anchorKind === 'filing' && i.complaintId === 'c1')).toBe(true);
    db.close();
  });

  it('returns an empty report when anchoring is not configured', async () => {
    const db = setup();
    const now = new Date().toISOString();
    db.prepare(`INSERT OR IGNORE INTO universities (id, name, domain, enrollment_ceiling, status) VALUES ('u1','U','u.edu',1000,'active')`).run();
    db.prepare(`INSERT INTO ml_complaints (id, university_id, category, urgency, staff_involved, owner_role, payload_hash, payload_locator, created_at, deadline_at, status, escalated, reopened, support_count, outcome_hash, last_updated_at)
      VALUES ('c1','u1','verbal','normal',0,'university',?,NULL,?,?, 'not_started',0,0,0,NULL,?)`)
      .run('ab'.repeat(32), now, new Date(Date.now()+3600000).toISOString(), now);

    const report = await reconcileAnchors(db, 1000, { anchoringConfigured: false });
    expect(report).toMatchObject({
      ok: true,
      anchoringConfigured: false,
      issues: [],
      summary: { missing: 0, delayed: 0, mismatching: 0, total: 0 },
    });
    db.close();
  });
});
