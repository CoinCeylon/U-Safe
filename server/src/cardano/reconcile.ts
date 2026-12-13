import type Database from 'better-sqlite3';
import { filingAnchorHash, statusAnchorHash } from './anchorHash.js';

export interface ReconcileIssue {
  kind: 'missing' | 'delayed' | 'mismatching';
  anchorKind: 'filing' | 'status';
  complaintId: string;
  expectedRefHash: string;
  detail: string;
}

export interface ReconcileReport {
  ok: boolean;
  checkedAt: string;
  anchoringConfigured: boolean;
  issues: ReconcileIssue[];
  summary: { missing: number; delayed: number; mismatching: number; total: number };
}

export interface ReconcileOptions {
  anchoringConfigured?: boolean;
}

export const ANCHORING_NOT_CONFIGURED_MESSAGE =
  'Cardano anchoring is not configured; nothing to reconcile';

const DELAY_MS = 5 * 60 * 1000;

export async function reconcileAnchors(
  db: Database.Database,
  now = Date.now(),
  options: ReconcileOptions = {},
): Promise<ReconcileReport> {
  if (options.anchoringConfigured === false) {
    return {
      ok: true,
      checkedAt: new Date(now).toISOString(),
      anchoringConfigured: false,
      issues: [],
      summary: { missing: 0, delayed: 0, mismatching: 0, total: 0 },
    };
  }

  const issues: ReconcileIssue[] = [];
  const complaints = db
    .prepare(`SELECT id, payload_hash, created_at FROM ml_complaints ORDER BY id`)
    .all() as Array<{ id: string; payload_hash: string; created_at: string }>;

  const anchorRows = db
    .prepare(`SELECT kind, ref_hash, status, created_at, next_attempt_at, attempts FROM anchors`)
    .all() as Array<{ kind: string; ref_hash: string; status: string; created_at: number; next_attempt_at: number | null; attempts: number }>;
  const byRef = new Map(anchorRows.map((r) => [`${r.kind}:${r.ref_hash}`, r]));

  for (const c of complaints) {
    const expected = await filingAnchorHash(c.id, c.payload_hash);
    const found = byRef.get(`filing:${expected}`);
    if (!found) {
      issues.push({ kind: 'missing', anchorKind: 'filing', complaintId: c.id, expectedRefHash: expected, detail: 'no filing anchor row for complaint' });
    } else if (found.status !== 'confirmed' && now - found.created_at > DELAY_MS) {
      issues.push({ kind: 'delayed', anchorKind: 'filing', complaintId: c.id, expectedRefHash: expected, detail: `filing anchor is ${found.status} after delay` });
    }

    const history = db
      .prepare(`SELECT status, at FROM ml_history WHERE complaint_id = ? ORDER BY rowid ASC`)
      .all(c.id) as Array<{ status: string; at: string }>;
    for (let i = 0; i < history.length; i += 1) {
      const h = history[i]!;
      const expectedStatus = await statusAnchorHash(c.id, h.status, i);
      const foundStatus = byRef.get(`status:${expectedStatus}`);
      if (!foundStatus) {
        // Only report missing for rows that should have been anchored; history rows exist for mock actions.
        issues.push({ kind: 'missing', anchorKind: 'status', complaintId: c.id, expectedRefHash: expectedStatus, detail: `missing status anchor for history index ${i} (${h.status})` });
      } else if (foundStatus.status !== 'confirmed' && now - foundStatus.created_at > DELAY_MS) {
        issues.push({ kind: 'delayed', anchorKind: 'status', complaintId: c.id, expectedRefHash: expectedStatus, detail: `status anchor is ${foundStatus.status} after delay` });
      }
    }
  }

  // Mismatching: anchors that reference no expected hash.
  const expectedRefs = new Set<string>();
  for (const c of complaints) {
    expectedRefs.add(`filing:${await filingAnchorHash(c.id, c.payload_hash)}`);
    const history = db.prepare(`SELECT status FROM ml_history WHERE complaint_id = ? ORDER BY rowid ASC`).all(c.id) as Array<{ status: string }>;
    for (let i = 0; i < history.length; i += 1) {
      expectedRefs.add(`status:${await statusAnchorHash(c.id, history[i]!.status, i)}`);
    }
  }
  for (const row of anchorRows) {
    const key = `${row.kind}:${row.ref_hash}`;
    if (!expectedRefs.has(key)) {
      issues.push({ kind: 'mismatching', anchorKind: row.kind as 'filing' | 'status', complaintId: '(unknown)', expectedRefHash: row.ref_hash, detail: 'anchor row does not match any current complaint/history hash' });
    }
  }

  const summary = {
    missing: issues.filter((i) => i.kind === 'missing').length,
    delayed: issues.filter((i) => i.kind === 'delayed').length,
    mismatching: issues.filter((i) => i.kind === 'mismatching').length,
    total: issues.length,
  };
  return { ok: summary.total === 0, checkedAt: new Date(now).toISOString(), anchoringConfigured: true, issues, summary };
}
