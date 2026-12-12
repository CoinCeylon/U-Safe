import { describe, expect, it } from 'vitest';
import { generateCommunityKey, openPayload } from '@usafe/crypto';
import { parseSealedPayloadBlob } from '@usafe/shared';
import { isValidNoteMessage, NOTE_MAX_LENGTH, sealNote } from './noteSeal';

describe('UGC note sealing (M079)', () => {
  it('seals a note the community key can open again', async () => {
    const communityKey = generateCommunityKey();
    const sealed = await sealNote('Please add the outcome date.', communityKey);
    expect(sealed.blobHash).toMatch(/^[0-9a-f]{64}$/);

    const parsed = parseSealedPayloadBlob(sealed.blobText);
    const payload = (await openPayload(parsed, communityKey)) as {
      message: string;
    };
    expect(payload.message).toBe('Please add the outcome date.');
  });

  it('refuses an empty note and a note past the limit', () => {
    expect(isValidNoteMessage('  ')).toBe(false);
    expect(isValidNoteMessage('a')).toBe(true);
    expect(isValidNoteMessage('x'.repeat(NOTE_MAX_LENGTH + 1))).toBe(false);
  });
});
