import '../server/src/env.js';
import { openDatabase } from '../server/src/db/index.js';
import { reconcileAnchors } from '../server/src/cardano/reconcile.js';

const dbPath = process.env.DATABASE_PATH?.trim() || process.env.DB_PATH?.trim() || './server/data/usafe.db';
const db = openDatabase(dbPath, './server/migrations');
const report = await reconcileAnchors(db);
console.log(`Reconciliation at ${report.checkedAt}`);
console.log(`missing=${report.summary.missing} delayed=${report.summary.delayed} mismatching=${report.summary.mismatching} total=${report.summary.total}`);
for (const issue of report.issues) {
  console.log(`- [${issue.kind}] ${issue.anchorKind} ${issue.complaintId}: ${issue.detail}`);
}
db.close();
if (!report.ok) process.exitCode = 1;
