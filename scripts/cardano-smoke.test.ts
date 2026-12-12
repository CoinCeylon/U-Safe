import { describe, expect, it } from 'vitest';
import {
  assertPreprodMode,
  formatCountdown,
  hasSecretLikeOutput,
  isExpectedRejection,
  parseSmokeArgs,
} from './cardano-smoke.js';

describe('cardano-smoke (offline)', () => {
  it('parses --certificate mode', () => {
    expect(parseSmokeArgs([])).toEqual({ certificate: false });
    expect(parseSmokeArgs(['--certificate'])).toEqual({ certificate: true });
  });

  it('refuses to run unless CARDANO_NETWORK=preprod', () => {
    expect(() => assertPreprodMode('preprod')).not.toThrow();
    expect(() => assertPreprodMode('mainnet')).toThrow(/CARDANO_NETWORK must be preprod/);
    expect(() => assertPreprodMode(undefined)).toThrow(/CARDANO_NETWORK must be preprod/);
    expect(() => assertPreprodMode('')).toThrow(/CARDANO_NETWORK must be preprod/);
  });

  it('formats countdown without busy-loop state', () => {
    expect(formatCountdown(120000)).toBe('2:00');
    expect(formatCountdown(61000)).toBe('1:01');
    expect(formatCountdown(1000)).toBe('0:01');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-500)).toBe('0:00');
  });

  it('treats script/validation failures as expected rejections', () => {
    expect(isExpectedRejection(new Error('Phase-2 script validation failed'))).toBe(true);
    expect(isExpectedRejection(new Error('tx rejected by provider'))).toBe(true);
    expect(isExpectedRejection('invalid-before')) .toBe(true);
  });

  it('detects secret-looking output', () => {
    expect(hasSecretLikeOutput('sponsor: addr_test1...')).toBe(false);
    expect(hasSecretLikeOutput('lock tx: abcd1234')).toBe(false);
    expect(hasSecretLikeOutput('PASS: early MarkOverdue was rejected')).toBe(false);
    expect(hasSecretLikeOutput('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')).toBe(true);
    expect(hasSecretLikeOutput('ed25519_sk1abc')).toBe(true);
    expect(hasSecretLikeOutput('private key leaked')).toBe(true);
  });
});
