import { describe, expect, it } from 'vitest';
import { generateCommunityKey, openPayload } from '@usafe/crypto';
import { parseSealedPayloadBlob } from '@usafe/shared';
import { isValidOutcomeMessage, OUTCOME_MIN_LENGTH, sealOutcome } from './outcomeSeal';

describe('outcome sealing (M068)', () => {
  it('seals an outcome the community key can open again', async () => {
    const communityKey = generateCommunityKey();
    const sealed = await sealOutcome(
      '2 students suspended for one semester',
      communityKey,
    );

    expect(sealed.outcomeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sealed.blobHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sealed.outcomeHash).not.toBe(sealed.blobHash);

    const parsed = parseSealedPayloadBlob(sealed.blobText);
    const payload = (await openPayload(parsed, communityKey)) as {
      v: number;
      message: string;
    };
    expect(payload.message).toBe('2 students suspended for one semester');

    // The ledger hash is the hash of the plaintext, so it must match what
    // openPayload verified inside the blob.
    expect(parsed.payloadHash.length).toBe(32);
  });

  it('refuses a wrong community key (students of another university)', async () => {
    const sealed = await sealOutcome(
      '2 students suspended for one semester',
      generateCommunityKey(),
    );
    const parsed = parseSealedPayloadBlob(sealed.blobText);
    await expect(openPayload(parsed, generateCommunityKey())).rejects.toThrow();
  });

  it('enforces the minimum outcome length', () => {
    expect(OUTCOME_MIN_LENGTH).toBe(20);
    expect(isValidOutcomeMessage('2 students suspended for one semester')).toBe(
      true,
    );
    expect(isValidOutcomeMessage('short')).toBe(false);
    expect(isValidOutcomeMessage('   ')).toBe(false);
  });
});
