import { describe, expect, it } from 'vitest';
import {
  assertOfficerHashesMatch,
  officerHashesMatch,
} from './lib/officerKeys';
import {
  buildOfficerHashRecord,
  defaultCeiling,
  hasSecretLikeFields,
  mergePreprod,
  mergeScriptRecords,
  planUniversities,
  sha256Hex,
  universityIdHex,
  type PreprodRecord,
} from './deploy-cardano';

const scripts = {
  network: 'preprod' as const,
  networkId: 0,
  accreditation: {
    title: 'accreditation.accreditation.mint',
    code: 'aa',
    hash: '11'.repeat(28),
    version: 'V3' as const,
    purpose: 'mint' as const,
  },
  registry: {
    title: 'registry.registry.spend',
    code: 'bb',
    hash: '22'.repeat(28),
    version: 'V3' as const,
    purpose: 'spend' as const,
    address: 'addr_test1registry',
  },
  deadline: {
    title: 'deadline.deadline.spend',
    code: 'cc',
    hash: '33'.repeat(28),
    version: 'V3' as const,
    purpose: 'spend' as const,
    address: 'addr_test1deadline',
  },
  certificate: {
    title: 'certificate.certificate.mint',
    code: 'dd',
    hash: '44'.repeat(28),
    version: 'V3' as const,
    purpose: 'mint' as const,
  },
};

describe('M094 deploy-cardano (pure logic)', () => {
  it('plans only universities that have no recorded mint tx', () => {
    const preprod: PreprodRecord = {
      network: 'preprod',
      universities: {
        moratuwa: {
          universityId: 'moratuwa',
          mintTxHash: 'tx-already-minted',
          refTokenName: 'ref-m',
          userTokenName: 'user-m',
        },
      },
    };

    const plan = planUniversities(preprod, ['moratuwa', 'peradeniya', 'colombo']);

    expect(plan.map((item) => item.universityId)).toEqual(['peradeniya', 'colombo']);
    expect(plan.every((item) => item.mintTxHash === null)).toBe(true);
    expect(plan.every((item) => /^[0-9a-f]+$/.test(item.refTokenName))).toBe(true);
  });

  it('produces an empty plan on an idempotent re-run (all mints recorded)', () => {
    const prefilled: PreprodRecord = {
      network: 'preprod',
      ugcMultisig: { scriptHash: 'aa'.repeat(28) },
      universities: {
        colombo: { universityId: 'colombo', mintTxHash: 'tx1', refTokenName: 'r1', userTokenName: 'u1' },
        moratuwa: { universityId: 'moratuwa', mintTxHash: 'tx2', refTokenName: 'r2', userTokenName: 'u2' },
        peradeniya: { universityId: 'peradeniya', mintTxHash: 'tx3', refTokenName: 'r3', userTokenName: 'u3' },
      },
    };

    expect(planUniversities(prefilled, ['colombo', 'moratuwa', 'peradeniya'])).toEqual([]);
  });

  it('merges preprod.json while keeping existing keys', () => {
    const existing: PreprodRecord = {
      network: 'preprod',
      ugcMultisig: { scriptHash: 'aa'.repeat(28), address: 'addr_test1multisig' },
      somethingElse: { keep: true },
    };

    const merged = mergePreprod(existing, [
      {
        universityId: 'moratuwa',
        mintTxHash: null,
        refTokenName: 'ref',
        userTokenName: 'user',
      },
    ]);

    expect(merged.ugcMultisig).toEqual(existing.ugcMultisig);
    expect(merged.somethingElse).toEqual({ keep: true });
    expect(merged.universities?.moratuwa?.universityId).toBe('moratuwa');
  });

  it('merges script records without dropping ugcMultisig', () => {
    const existing: PreprodRecord = {
      network: 'preprod',
      ugcMultisig: { scriptHash: 'aa'.repeat(28) },
      universities: {
        moratuwa: { universityId: 'moratuwa', mintTxHash: 'tx1', refTokenName: 'r', userTokenName: 'u' },
      },
    };

    const merged = mergeScriptRecords(existing, scripts);

    expect(merged.ugcMultisig).toEqual(existing.ugcMultisig);
    expect(merged.universities?.moratuwa?.mintTxHash).toBe('tx1');
    expect(merged.accreditationPolicyId).toBe(scripts.accreditation.hash);
    expect(merged.scripts?.registry?.address).toBe('addr_test1registry');
  });

  it('rejects a mismatch between dev-key hashes and ugc-officers.json', () => {
    expect(() =>
      assertOfficerHashesMatch(
        ['11'.repeat(28), '22'.repeat(28), '33'.repeat(28)],
        ['11'.repeat(28), '22'.repeat(28), '44'.repeat(28)],
      ),
    ).toThrow(/do not match/);

    // Matching hashes are accepted (and comparison is case-insensitive).
    expect(() =>
      assertOfficerHashesMatch(
        ['AA'.repeat(28), 'bb'.repeat(28), 'CC'.repeat(28)],
        ['aa'.repeat(28), 'BB'.repeat(28), 'cc'.repeat(28)],
      ),
    ).not.toThrow();
  });

  it('treats a missing dev-key or officers file as "no comparison possible"', () => {
    expect(() => assertOfficerHashesMatch(null, ['aa'.repeat(28)])).not.toThrow();
    expect(() => assertOfficerHashesMatch(['aa'.repeat(28)], null)).not.toThrow();
  });

  it('output record contains no secret-looking fields', () => {
    const record = mergeScriptRecords({ network: 'preprod' }, scripts);
    const planned = planUniversities(record, ['moratuwa', 'peradeniya']);
    const merged = mergePreprod(record, planned);

    expect(hasSecretLikeFields(merged)).toBe(false);
    expect(hasSecretLikeFields(buildOfficerHashRecord(['aa'.repeat(28), 'bb'.repeat(28), 'cc'.repeat(28)]))).toBe(false);
  });

  it('hashes names and encodes university ids deterministically', () => {
    expect(universityIdHex('moratuwa')).toBe(Buffer.from('moratuwa', 'utf8').toString('hex'));
    expect(sha256Hex('University of Moratuwa')).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex('University of Moratuwa')).toBe(sha256Hex('University of Moratuwa'));
    expect(defaultCeiling(5000)).toBe(5000);
    expect(defaultCeiling(0)).toBe(1000000);
    expect(defaultCeiling(undefined)).toBe(1000000);
  });

  it('officer hash comparison is order-sensitive and complete', () => {
    expect(officerHashesMatch(['a'.repeat(56), 'b'.repeat(56), 'c'.repeat(56)], ['a'.repeat(56), 'b'.repeat(56), 'c'.repeat(56)])).toBe(true);
    expect(officerHashesMatch(['a'.repeat(56), 'b'.repeat(56), 'c'.repeat(56)], ['c'.repeat(56), 'b'.repeat(56), 'a'.repeat(56)])).toBe(false);
  });
});
