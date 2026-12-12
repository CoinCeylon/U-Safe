import { describe, expect, it } from 'vitest';
import { modeBannerText, shouldShowMockBanner } from './frame';

describe('mode banner (M048 / M111)', () => {
  it('shows mock warning only when the server reports mock mode', () => {
    expect(shouldShowMockBanner('mock')).toBe(true);
    expect(shouldShowMockBanner('testnet')).toBe(false);
    expect(shouldShowMockBanner(undefined)).toBe(false);
    expect(shouldShowMockBanner('')).toBe(false);
  });

  it('returns the banner text for mock and testnet modes', () => {
    expect(modeBannerText('mock')).toBe('MOCK MODE: anonymity is simulated');
    expect(modeBannerText('testnet')).toBe('TESTNET: connected to real chains');
    expect(modeBannerText(undefined)).toBeNull();
    expect(modeBannerText('')).toBeNull();
  });
});
