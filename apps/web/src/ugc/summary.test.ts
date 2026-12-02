import { describe, expect, it } from 'vitest';
import {
  formatAverageFirstAction,
  isNationalSummary,
  protectedCountLabel,
  type NationalSummary,
} from './summary';

const summary = (overrides: Partial<NationalSummary> = {}): NationalSummary => ({
  totalComplaints: 10,
  activeUniversities: 2,
  statusCounts: {
    notStarted: 4,
    pendingInvestigation: 3,
    finished: 3,
  },
  averageTimeToFirstActionSeconds: 90000,
  overdue: 2,
  staffInvolved: 1,
  byCategory: { verbal: 6, other: null },
  universities: [
    {
      universityId: 'uni-1',
      name: 'University One',
      status: 'active',
      complaints: 10,
      pendingInvestigation: 3,
      finished: 3,
      overdue: 2,
      supportersTotal: 21,
    },
  ],
  ...overrides,
});

describe('national summary view helpers (M076)', () => {
  it('formats the average time to first action for humans', () => {
    expect(formatAverageFirstAction(null)).toBe('No staff action yet');
    expect(formatAverageFirstAction(45 * 60)).toBe('45 minutes');
    // 30 minutes rounds up to at least one minute floor.
    expect(formatAverageFirstAction(10)).toBe('1 minutes');
    expect(formatAverageFirstAction(2 * 60 * 60)).toBe('2.0 hours');
    expect(formatAverageFirstAction(1.5 * 24 * 60 * 60)).toBe('1.5 days');
  });

  it('labels small-group-protected counts', () => {
    expect(protectedCountLabel(7)).toBe('7');
    expect(protectedCountLabel(null)).toBe('fewer than 5');
    expect(protectedCountLabel(0)).toBe('0');
  });

  it('accepts a well-formed summary payload and rejects malformed ones', () => {
    expect(isNationalSummary(summary())).toBe(true);
    expect(isNationalSummary(summary({ averageTimeToFirstActionSeconds: null }))).toBe(
      true,
    );

    expect(isNationalSummary(null)).toBe(false);
    expect(isNationalSummary({})).toBe(false);
    expect(
      isNationalSummary(summary({ totalComplaints: -1 })),
    ).toBe(false);
    expect(
      isNationalSummary(
        summary({ statusCounts: { notStarted: 4, pendingInvestigation: 3, finished: '3' as unknown as number } }),
      ),
    ).toBe(false);
    expect(
      isNationalSummary(
        summary({
          universities: [
            {
              universityId: 'uni-1',
              name: 'University One',
              status: 'active',
              complaints: 1,
              pendingInvestigation: 0,
              finished: 1,
              overdue: 0,
              supportersTotal: 2,
            },
            { universityId: 'uni-2' } as unknown as NationalSummary['universities'][number],
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isNationalSummary(
        summary({ averageTimeToFirstActionSeconds: 'soon' as unknown as number }),
      ),
    ).toBe(false);
  });
});
