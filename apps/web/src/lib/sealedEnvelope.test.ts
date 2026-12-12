import { generateCommunityKey } from '@usafe/crypto';
import { describe, expect, it } from 'vitest';
import {
  buildSealedEnvelope,
  openCommunityEnvelope,
} from './sealedEnvelope';

describe('community envelope reader (M067 regression)', () => {
  it('opens a complaint envelope written by the submission pipeline', async () => {
    const key = generateCommunityKey();
    const sealed = await buildSealedEnvelope(
      {
        description: 'A complaint description written by the student.',
        accusedPersonDetails: 'A final-year student.',
        evidence: [],
      },
      key,
      { kind: 'community' },
    );

    const payload = (await openCommunityEnvelope(sealed.bytes, key)) as {
      description: string;
      accusedPersonDetails: string;
    };
    expect(payload.description).toBe(
      'A complaint description written by the student.',
    );
    expect(payload.accusedPersonDetails).toBe('A final-year student.');
  });

  it('refuses a UGC-only envelope in the university reader', async () => {
    const key = generateCommunityKey();
    const sealed = await buildSealedEnvelope(
      { description: 'UGC-only complaint', evidence: [] },
      key,
      {
        kind: 'ugc-only',
        sealedKeyWrapped: new Uint8Array([1, 2, 3]),
      },
    );

    await expect(
      openCommunityEnvelope(sealed.bytes, key),
    ).rejects.toThrow(/UGC only/);
  });
});
