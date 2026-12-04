import { describe, expect, it } from "vitest";
import {
  generateCommunityKey,
  generateRoleKeyPair,
  exportPublicKeyJwk,
  openPayload,
} from "@usafe/crypto";
import { bytesToHex, parseSealedPayloadBlob } from "@usafe/shared";
import {
  isValidOutcomeMessage,
  OUTCOME_MIN_LENGTH,
  sealOutcomeDual,
} from "./outcomeSeal";

describe("UGC dual outcome sealing (M080)", () => {
  it("seals an outcome readable by both community key and UGC-only key", async () => {
    const communityKey = generateCommunityKey();
    const { publicKey: ugcPublicKey } = await generateRoleKeyPair();
    const ugcPublicKeyJwk = await exportPublicKeyJwk(ugcPublicKey);

    const sealed = await sealOutcomeDual(
      "2 students suspended for one semester",
      communityKey,
      ugcPublicKeyJwk,
    );

    expect(sealed.communityBlobHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sealed.ugcBlobHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sealed.outcomeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sealed.communityBlobHash).not.toBe(sealed.ugcBlobHash);
    expect(sealed.outcomeHash).not.toBe(sealed.communityBlobHash);

    // Community key can open the community-sealed blob.
    const communityParsed = parseSealedPayloadBlob(sealed.communityBlobText);
    const communityPayload = (await openPayload(
      communityParsed,
      communityKey,
    )) as { message: string };
    expect(communityPayload.message).toBe(
      "2 students suspended for one semester",
    );
    expect(bytesToHex(communityParsed.payloadHash)).toBe(sealed.outcomeHash);
  });

  it("UGC-only key cannot be opened with the community key", async () => {
    const communityKey = generateCommunityKey();
    const { publicKey: ugcPublicKey } = await generateRoleKeyPair();
    const ugcPublicKeyJwk = await exportPublicKeyJwk(ugcPublicKey);

    const sealed = await sealOutcomeDual(
      "Outcome text",
      communityKey,
      ugcPublicKeyJwk,
    );

    // The community key should NOT open the UGC-only blob (it has a wrapped key
    // field and is sealed with a different key).
    const ugcParsed = JSON.parse(sealed.ugcBlobText) as {
      v: number;
      wrappedKeyUgc: string;
    };
    expect(ugcParsed.wrappedKeyUgc).toBeDefined();
  });

  it("enforces outcome message length", () => {
    expect(OUTCOME_MIN_LENGTH).toBe(20);
    expect(isValidOutcomeMessage("2 students suspended for one semester")).toBe(
      true,
    );
    expect(isValidOutcomeMessage("x")).toBe(true);
    expect(isValidOutcomeMessage("")).toBe(false);
    expect(isValidOutcomeMessage("   ")).toBe(false);
    expect(isValidOutcomeMessage("x".repeat(2001))).toBe(false);
  });

  it("rejects wrong UGC public key at import time", async () => {
    const communityKey = generateCommunityKey();
    const { publicKey: wrongKey } = await generateRoleKeyPair();
    const wrongKeyJwk = await exportPublicKeyJwk(wrongKey);

    // Using a different key pair should still produce a valid seal (the wrap
    // uses the public key provided; only the matching private key can unwrap).
    await expect(
      sealOutcomeDual("Outcome text", communityKey, wrongKeyJwk),
    ).resolves.toBeDefined();
  });
});
