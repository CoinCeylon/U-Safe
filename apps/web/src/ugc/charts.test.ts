import { describe, expect, it } from 'vitest';
import {
  barChartGeometry,
  barChartSvg,
  escapeSvgText,
  stackedBarGeometry,
  stackedBarSvg,
  type BarDatum,
  type StackedSegment,
} from './charts';

const data: BarDatum[] = [
  { label: 'Alpha University', value: 6 },
  { label: 'Beta University', value: 3 },
  { label: 'Gamma University', value: 0 },
];

describe('bar chart geometry (M076)', () => {
  it('scales bars so the largest value fills the plot area', () => {
    const bars = barChartGeometry(data, {
      width: 320,
      height: 200,
      padding: 8,
      labelHeight: 34,
      gap: 6,
    });
    expect(bars).toHaveLength(3);

    // Plot area: 200 - 8 (padding) - 34 (labels) = 158 high.
    const tallest = bars[0]!;
    expect(tallest.height).toBe(158);
    expect(tallest.y).toBe(8);
    expect(bars[1]!.height).toBe(79);
    expect(bars[1]!.y).toBe(8 + 158 - 79);
    // A zero-value bar has zero height at the bottom of the plot.
    expect(bars[2]!.height).toBe(0);
    expect(bars[2]!.y).toBe(8 + 158);

    // Bars do not overlap and stay inside the viewBox.
    for (let index = 1; index < bars.length; index += 1) {
      expect(bars[index]!.x).toBeGreaterThanOrEqual(
        bars[index - 1]!.x + bars[index - 1]!.width,
      );
    }
    const last = bars[2]!;
    expect(last.x + last.width).toBeLessThanOrEqual(320 - 8);
  });

  it('handles an empty dataset without dividing by zero', () => {
    expect(barChartGeometry([])).toEqual([]);
    expect(barChartGeometry([{ label: 'Only', value: 0 }])).toHaveLength(1);
    expect(barChartGeometry([{ label: 'Only', value: 0 }])[0]!.height).toBe(0);
  });

  it('renders one rect and one value label per bar, with escaped text', () => {
    const svg = barChartSvg([
      { label: 'A & B <"Uni">', value: 2 },
      { label: 'Safe', value: 1 },
    ]);
    expect(svg).toContain('<svg');
    expect(svg.match(/<rect /g)).toHaveLength(2);
    expect(svg).toContain('A &amp; B &lt;&quot;Uni&quot;&gt;');
    // Each bar exposes its data to assistive technology.
    expect(svg.match(/role="img"/g)).toHaveLength(2);
    expect(svg).toContain('aria-label="A &amp; B &lt;&quot;Uni&quot;&gt;: 2"');
    // Long labels are truncated for narrow screens.
    expect(svg).toContain('…');
  });
});

const segments: StackedSegment[] = [
  { label: 'Not started', value: 2, color: '#b45309' },
  { label: 'Pending investigation', value: 1, color: '#0f766e' },
  { label: 'Finished', value: 3, color: '#15803d' },
];

describe('stacked bar geometry (M076)', () => {
  it('splits the width proportionally to each value share', () => {
    const items = stackedBarGeometry(segments, { width: 300, height: 28 });
    expect(items).toHaveLength(3);
    // Total 6 over 300px: 2 -> 100, 1 -> 50, 3 -> 150.
    expect(items.map((item) => item.width)).toEqual([100, 50, 150]);
    expect(items[0]!.x).toBe(0);
    expect(items[1]!.x).toBe(100);
    expect(items[2]!.x).toBe(150);
    expect(items[2]!.x + items[2]!.width).toBe(300);
    for (const item of items) {
      expect(item.height).toBe(28);
    }
  });

  it('returns no segments for an empty or all-zero stack', () => {
    expect(stackedBarGeometry([])).toEqual([]);
    expect(
      stackedBarGeometry([
        { label: 'A', value: 0, color: '#000000' },
        { label: 'B', value: 0, color: '#111111' },
      ]),
    ).toEqual([]);
  });

  it('renders one rect per non-empty segment', () => {
    const svg = stackedBarSvg(segments, { width: 300, height: 28 });
    expect(svg).toContain('<svg');
    expect(svg.match(/<rect /g)).toHaveLength(3);
    expect(svg).toContain('fill="#b45309"');
    expect(svg).toContain('aria-label="Pending investigation: 1"');

    expect(stackedBarSvg([])).not.toContain('<rect');
  });

  it('escapes ampersands, angle brackets and quotes', () => {
    expect(escapeSvgText('a&b<c>"d\'e')).toBe(
      'a&amp;b&lt;c&gt;&quot;d&#39;e',
    );
  });
});
