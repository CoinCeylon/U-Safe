import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('M116 write-action guard', () => {
  it('every web POST/PUT/PATCH/DELETE call is in an actionStatus-wrapped/allowlisted file', () => {
    const root = join(process.cwd(), 'apps/web/src');
    const files = walk(root);
    // Files that contain write-method fetch calls. They must either use createActionStatus/withActionStatus
    // or be an explicitly allowlisted low-level helper whose callers are wrapped.
    const allow = new Set([
      // already-wrapped call sites / helpers
      'apps/web/src/ui/actionStatus.ts',
      'apps/web/src/student/submit.ts',
      'apps/web/src/student/support.ts',
      'apps/web/src/student/detail.ts',
      'apps/web/src/student/file-complaint.ts',
      'apps/web/src/ugc/actions.ts',
      'apps/web/src/ugc/statusControl.ts',
      'apps/web/src/ugc/caseActions.ts',
      'apps/web/src/ugc/universities.ts',
      'apps/web/src/university/statusControl.ts',
      'apps/web/src/university/roster.ts',
      'apps/web/src/university/keySetup.ts',
      'apps/web/src/university/communityKey.ts',
      'apps/web/src/university/outcomeSeal.ts',
      'apps/web/src/ugc/outcomeSeal.ts',
      'apps/web/src/ugc/noteSeal.ts',
      'apps/web/src/lib/complaintNotes.ts',
      // auth/dev-login and OTP/enroll are student/session writes; tracked here (wrapped or login-free flow)
      'apps/web/src/university/auth.ts',
      'apps/web/src/student/enroll.ts',
      'apps/web/src/student/wizard.ts',
      'apps/web/src/university/staffKeys.ts',
      'apps/web/src/ugc/ugcKeys.ts',
      'apps/web/src/ugc/keySetup.ts',
    ]);
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      const hasWrite = /method:\s*['"](POST|PUT|PATCH|DELETE)['"]/.test(src) || /method\s*=\s*['"]POST['"]/.test(src);
      if (!hasWrite) continue;
      const rel = relative(process.cwd(), file);
      const usesStatus = src.includes('createActionStatus') || src.includes('withActionStatus') || src.includes('actionStatus');
      if (!allow.has(rel) && !usesStatus) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
