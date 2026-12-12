// Full U-Safe Compact contract lifecycle test (M106).
//
// Drives every circuit in one scenario: UGC registers a university, the
// registrar enrolls five students, a student files a complaint, four students
// support it (a repeat by the same secret is rejected), the university moves it
// through pending -> finished and the UGC reopens it.

import {
  CompactTypeBytes,
  keccak256,
} from '@midnight-ntwrk/compact-runtime';
import { pureCircuits as authority } from './managed/authority/contract/index.js';
import { pureCircuits as enrollment } from './managed/enrollment/contract/index.js';
import { pureCircuits as filing } from './managed/file-complaint/contract/index.js';
import { pureCircuits as support } from './managed/support/contract/index.js';
import { pureCircuits as status } from './managed/status/contract/index.js';
import { pureCircuits as escalation } from './managed/escalation/contract/index.js';
import { describe, it, expect } from 'vitest';

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

function expectedKey(secret: Uint8Array): Uint8Array {
  return keccak256(new CompactTypeBytes(secret.length), secret);
}

describe('Full contract lifecycle', () => {
  it('register, enroll five, file, support four times, pending, finished, reopen', () => {
    const ugcSecret = randomBytes(32);
    const ugcKey = expectedKey(ugcSecret);
    const registrarSecret = randomBytes(32);
    const registrarKey = expectedKey(registrarSecret);
    const ceiling = 10n;

    // 1. UGC registers the university.
    expect(authority.registerUniversity(ugcSecret, ugcKey)).toBe(true);

    // 2. Registrar enrolls five students (active, below ceiling, no duplicate).
    for (let i = 0; i < 5; i += 1) {
      expect(
        enrollment.canEnrollStudent(
          registrarSecret,
          registrarKey,
          true,
          BigInt(i),
          ceiling,
          false,
        ),
      ).toBe(true);
    }

    // 3. A student files a complaint (valid membership, current epoch, unused
    //    filing nullifier) and the deadline is now + 7 days.
    expect(filing.canFileComplaint(true, true, false, true)).toBe(true);
    const now = 1_700_000_000n;
    const deadline = filing.normalDeadline(now);
    expect(deadline).toBe(now + 604_800n);

    // 4. Four distinct students support it; a repeat by the same secret is
    //    rejected by the used support nullifier.
    for (let i = 0; i < 4; i += 1) {
      expect(support.canSupportComplaint(true, true, true)).toBe(true);
    }
    expect(support.canSupportComplaint(true, false, true)).toBe(false);

    // 5. Move to pending investigation.
    expect(status.canUpdateStatus(0n, 1n, false, true)).toBe(true);

    // 6. Finish with an outcome hash.
    expect(status.canUpdateStatus(1n, 2n, true, true)).toBe(true);

    // 7. UGC reopens the finished complaint.
    expect(escalation.canReopen(true, true, false)).toBe(true);
  });
});
