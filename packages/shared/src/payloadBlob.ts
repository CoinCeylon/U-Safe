// Wire format of the sealed complaint payload blob (M060 writer, M067/M078
// readers). The blob uploaded to the blob store is a JSON document holding
// the @usafe/crypto SealedPayload components: base64(iv), base64(ciphertext)
// and the hex SHA-256 of the plaintext JSON payload. The blob's own SHA-256
// (computed by the server on upload) is the payload locator stored in the
// ledger.
//
// The plaintext payload itself contains the description, optional accused
// details and the evidence manifest. Nothing in the manifest is secret to the
// university, but all of it is sealed with the community key so the server
// and the chain never see complaint text.

/** One evidence file as recorded in the sealed payload's evidence manifest. */
export interface EvidenceManifestEntry {
  /** Original file name chosen by the student. */
  name: string;
  /** MIME type, for preview vs download decisions. */
  type: string;
  /** Plaintext byte size. */
  size: number;
  /** SHA-256 hex of the encrypted blob — its locator in the blob store. */
  hash: string;
  /**
   * Per-file AES key wrapped for each reader. The university copy is absent
   * for staff-involved complaints, which only the UGC may open.
   */
  wrappedKeys: {
    ugc: string;
    university?: string;
  };
}

/** Plaintext payload sealed inside the community-key blob. */
export interface ComplaintPayload {
  description: string;
  accusedPersonDetails?: string;
  evidence: EvidenceManifestEntry[];
}

/** Serialized SealedPayload document stored as one blob. */
export interface SealedPayloadBlob {
  v: 1;
  iv: string;
  ciphertext: string;
  payloadHash: string;
}

export const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

export const hexToBytes = (hex: string): Uint8Array => {
  if (hex.length === 0 || hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) {
    throw new Error('invalid hex string');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
};

export const bytesToBase64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes));

export const base64ToBytes = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/** Serializes a sealed payload into the JSON blob document. */
export const serializeSealedPayloadBlob = (
  iv: Uint8Array,
  ciphertext: Uint8Array,
  payloadHash: Uint8Array,
): string =>
  JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
    payloadHash: bytesToHex(payloadHash),
  } satisfies SealedPayloadBlob);

/**
 * Parses a fetched payload blob back into the SealedPayload components.
 * Throws on any structural problem so callers can show an integrity warning.
 */
export const parseSealedPayloadBlob = (
  blobText: string,
): { iv: Uint8Array; ciphertext: Uint8Array; payloadHash: Uint8Array } => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(blobText);
  } catch {
    throw new Error('payload blob is not valid JSON');
  }
  const record = parsed as Partial<SealedPayloadBlob>;
  if (
    record.v !== 1 ||
    typeof record.iv !== 'string' ||
    typeof record.ciphertext !== 'string' ||
    typeof record.payloadHash !== 'string'
  ) {
    throw new Error('payload blob has an unexpected format');
  }
  return {
    iv: base64ToBytes(record.iv),
    ciphertext: base64ToBytes(record.ciphertext),
    payloadHash: hexToBytes(record.payloadHash),
  };
};
