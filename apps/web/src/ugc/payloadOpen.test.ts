import { describe, expect, it } from 'vitest';
import {
  generateCommunityKey,
  generateRoleKeyPair,
  sealPayload,
  wrapAesKeyBytes,
} from '@usafe/crypto';
import {
  bytesToBase64,
  bytesToHex,
  serializeSealedPayloadBlob,
  type ComplaintPayload,
} from '@usafe/shared';
import {
  buildSealedEnvelope,
  bytesToBase64 as envelopeBase64,
} from '../lib/sealedEnvelope';
import { openUgcComplaintPayload, openUgcOutcome } from './payloadOpen';

const payload: ComplaintPayload = {
  description: 'Two seniors forced first-years to perform humiliating acts.',
  accusedPersonDetails: 'Mr. Perera, hostel warden',
  evidence: [],
};

describe('UGC payload opening (M078)', () => {
  it('opens a normal complaint through the UGC-wrapped community key', async () => {
    const ugcPair = await generateRoleKeyPair();
    const communityKey = generateCommunityKey();
    const wrappedForUgc = bytesToBase64(
      await wrapAesKeyBytes(communityKey, ugcPair.publicKey),
    );
    const { bytes } = await buildSealedEnvelope(payload, communityKey, {
      kind: 'community',
    });

    let requestedCommunityKey = false;
    const opened = await openUgcComplaintPayload({
      ownerRole: 'university',
      universityId: 'uni-1',
      payloadLocator: 'locator-1',
      privateKey: ugcPair.privateKey,
      fetchCommunityKeyWrapped: (universityId) => {
        requestedCommunityKey = true;
        expect(universityId).toBe('uni-1');
        return Promise.resolve(wrappedForUgc);
      },
      fetchBlob: (hash) => {
        expect(hash).toBe('locator-1');
        return Promise.resolve(bytes);
      },
    });

    expect(requestedCommunityKey).toBe(true);
    expect(opened.payload).toEqual(payload);
    // The community key comes back for the outcome message (M068).
    expect(opened.communityKey).toEqual(communityKey);
  });

  it('opens a staff-involved complaint with the UGC-only key', async () => {
    const ugcPair = await generateRoleKeyPair();
    const ugcOnlyKey = generateCommunityKey();
    const { bytes } = await buildSealedEnvelope(payload, ugcOnlyKey, {
      kind: 'ugc-only',
      sealedKeyWrapped: await wrapAesKeyBytes(
        ugcOnlyKey,
        ugcPair.publicKey,
      ),
    });

    // The community-key fetcher must never be called for UGC-owned cases.
    const opened = await openUgcComplaintPayload({
      ownerRole: 'ugc',
      universityId: 'uni-1',
      payloadLocator: 'locator-2',
      privateKey: ugcPair.privateKey,
      fetchCommunityKeyWrapped: () =>
        Promise.reject(new Error('community key must not be requested')),
      fetchBlob: () => Promise.resolve(bytes),
    });

    expect(opened.payload).toEqual(payload);
    // UGC-only payloads never expose a community key.
    expect(opened.communityKey).toBeNull();
  });

  it('refuses mismatched kinds, missing locators and wrong keys', async () => {
    const ugcPair = await generateRoleKeyPair();
    const communityKey = generateCommunityKey();
    const communityEnvelope = await buildSealedEnvelope(payload, communityKey, {
      kind: 'community',
    });

    // A community envelope claimed as UGC-owned fails.
    await expect(
      openUgcComplaintPayload({
        ownerRole: 'ugc',
        universityId: 'uni-1',
        payloadLocator: 'locator-1',
        privateKey: ugcPair.privateKey,
        fetchCommunityKeyWrapped: () =>
          Promise.reject(new Error('must not be called')),
        fetchBlob: () => Promise.resolve(communityEnvelope.bytes),
      }),
    ).rejects.toThrow(/not sealed for the UGC only/);

    // No locator: nothing to decrypt.
    await expect(
      openUgcComplaintPayload({
        ownerRole: 'university',
        universityId: 'uni-1',
        payloadLocator: null,
        privateKey: ugcPair.privateKey,
        fetchCommunityKeyWrapped: () =>
          Promise.reject(new Error('must not be called')),
        fetchBlob: () => Promise.reject(new Error('must not be called')),
      }),
    ).rejects.toThrow(/no encrypted payload/);

    // A wrong private key cannot unwrap the community key.
    const otherPair = await generateRoleKeyPair();
    const wrapped = envelopeBase64(
      await wrapAesKeyBytes(communityKey, ugcPair.publicKey),
    );
    await expect(
      openUgcComplaintPayload({
        ownerRole: 'university',
        universityId: 'uni-1',
        payloadLocator: 'locator-1',
        privateKey: otherPair.privateKey,
        fetchCommunityKeyWrapped: () => Promise.resolve(wrapped),
        fetchBlob: () => Promise.resolve(communityEnvelope.bytes),
      }),
    ).rejects.toThrow();
  });

  it('opens the community-sealed outcome and verifies its hash', async () => {
    const communityKey = generateCommunityKey();
    const sealed = await sealPayload(
      { v: 1, message: 'Two students suspended for one semester.' },
      communityKey,
    );
    const blobText = serializeSealedPayloadBlob(
      sealed.iv,
      sealed.ciphertext,
      sealed.payloadHash,
    );
    const outcomeHash = bytesToHex(sealed.payloadHash);

    const message = await openUgcOutcome({
      outcomeLocator: 'outcome-locator',
      outcomeHash,
      communityKey,
      fetchBlobText: (hash) => {
        expect(hash).toBe('outcome-locator');
        return Promise.resolve(blobText);
      },
    });
    expect(message).toBe('Two students suspended for one semester.');

    // A tampered (swapped) ledger hash fails verification.
    const tampered = await openUgcOutcome({
      outcomeLocator: 'outcome-locator',
      outcomeHash: '0'.repeat(64),
      communityKey,
      fetchBlobText: () => Promise.resolve(blobText),
    });
    expect(tampered).toBeNull();

    // No community key (UGC-only case): not readable here.
    expect(
      await openUgcOutcome({
        outcomeLocator: 'outcome-locator',
        outcomeHash,
        communityKey: null,
        fetchBlobText: () => Promise.resolve(blobText),
      }),
    ).toBeNull();

    // No locator: nothing recorded.
    expect(
      await openUgcOutcome({
        outcomeLocator: null,
        outcomeHash: null,
        communityKey,
        fetchBlobText: () => Promise.reject(new Error('must not be called')),
      }),
    ).toBeNull();
  });
});
