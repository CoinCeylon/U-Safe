import { describe, expect, it } from 'vitest';
import {
  actionKindLabel,
  actionStatusLabel,
  actionStatusVariant,
  actionSubject,
  approvalNames,
  approvalProgress,
  universityStatusLabel,
  universityStatusVariant,
  type UgcActionView,
} from './actionView';

const action = (overrides: Partial<UgcActionView> = {}): UgcActionView => ({
  id: 'action-1',
  kind: 'register_university',
  payload: {
    name: 'New University',
    domain: 'new.edu',
    enrollmentCeiling: 250,
    registrarEmail: 'registrar@new.edu',
  },
  status: 'pending',
  proposedBy: { id: 1, displayName: 'Officer One' },
  createdAt: '2026-03-01T10:00:00.000Z',
  decidedAt: null,
  result: null,
  approvals: [],
  approvalsRequired: 2,
  ...overrides,
});

describe('UGC action view helpers (M075)', () => {
  it('labels each action kind and shows a readable subject', () => {
    expect(actionKindLabel('register_university')).toBe('Register university');
    expect(actionKindLabel('suspend_university')).toBe('Suspend university');
    expect(actionKindLabel('set_ceiling')).toBe('Change enrollment ceiling');
    expect(actionKindLabel('unknown')).toBe('unknown');

    expect(actionSubject(action())).toBe('New University (new.edu)');
    expect(
      actionSubject(
        action({
          kind: 'suspend_university',
          payload: { universityId: 'moratuwa' },
        }),
      ),
    ).toBe('moratuwa');
    expect(
      actionSubject(
        action({
          kind: 'set_ceiling',
          payload: { universityId: 'moratuwa', enrollmentCeiling: 900 },
        }),
      ),
    ).toBe('moratuwa (ceiling 900)');
  });

  it('counts distinct approvals and names the approving officers', () => {
    const one = action({
      approvals: [
        { officerId: 1, displayName: 'Officer One', signedAt: '2026-03-01' },
      ],
    });
    expect(approvalProgress(one)).toBe('1 of 2 officers approved');
    expect(approvalNames(one)).toEqual(['Officer One']);

    const two = action({
      status: 'approved',
      approvals: [
        { officerId: 1, displayName: null, signedAt: '2026-03-01' },
        { officerId: 2, displayName: 'Officer Two', signedAt: '2026-03-02' },
      ],
    });
    expect(approvalProgress(two)).toBe('2 of 2 officers approved');
    expect(approvalNames(two)).toEqual(['Officer 1', 'Officer Two']);
  });

  it('maps action and university statuses to labels and badge tones', () => {
    expect(actionStatusLabel('pending')).toBe('Pending');
    expect(actionStatusLabel('approved')).toBe('Approved');
    expect(actionStatusLabel('rejected')).toBe('Rejected');
    expect(actionStatusVariant('pending')).toBe('warning');
    expect(actionStatusVariant('approved')).toBe('success');
    expect(actionStatusVariant('rejected')).toBe('danger');

    expect(universityStatusLabel('active')).toBe('Active');
    expect(universityStatusLabel('suspended')).toBe('Suspended');
    expect(universityStatusVariant('active')).toBe('success');
    expect(universityStatusVariant('suspended')).toBe('danger');
    expect(universityStatusVariant('other')).toBe('neutral');
  });
});
