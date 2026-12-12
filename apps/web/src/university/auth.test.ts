import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearSession, loadSession, saveSession, type StaffSession } from './auth';

const ugcStorageKey = 'usafe.ugc.session';
let originalStorage: PropertyDescriptor | undefined;

beforeEach(() => {
  originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});

afterEach(() => {
  if (originalStorage === undefined) {
    delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
  } else {
    Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
  }
});

describe('portal-specific staff sessions (M073)', () => {
  it('keeps UGC and university staff sessions isolated', () => {
    const university: StaffSession = {
      token: 'university-token',
      staff: {
        id: 1,
        role: 'admin',
        universityId: 'uni-1',
        displayName: 'University Admin',
        address: 'addr-university',
        authorityPublicKey: null,
      },
    };
    const ugc: StaffSession = {
      token: 'ugc-token',
      staff: {
        id: 2,
        role: 'ugc_officer',
        universityId: null,
        displayName: 'Demo UGC Officer 1',
        address: 'addr-ugc',
        authorityPublicKey: null,
      },
    };

    saveSession(university);
    saveSession(ugc, ugcStorageKey);
    expect(loadSession()?.token).toBe('university-token');
    expect(loadSession(ugcStorageKey)).toEqual(ugc);

    clearSession(ugcStorageKey);
    expect(loadSession(ugcStorageKey)).toBeNull();
    expect(loadSession()?.token).toBe('university-token');
  });
});
