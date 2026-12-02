// Hand-written SVG charts for the UGC national summary dashboard (M076).
//
// No chart library: every chart is assembled from pure functions that compute
// geometry (unit-testable in Node, where the web workspace tests run) and a
// small builder that turns that geometry into an inline SVG string.

export interface BarDatum {
  label: string;
  value: number;
}

export interface BarGeometryItem {
  /** Left edge of the bar inside the viewBox. */
  x: number;
  /** Top edge of the bar inside the viewBox. */
  y: number;
  width: number;
  height: number;
  /** Bar colour (bars use the calm primary). */
  color: string;
  label: string;
  value: number;
}

export const BAR_COLOR = '#0f766e';

export interface BarChartOptions {
  width?: number;
  height?: number;
  padding?: number;
  labelHeight?: number;
  gap?: number;
}

const DEFAULT_BAR_OPTIONS: Required<BarChartOptions> = {
  width: 320,
  height: 200,
  padding: 8,
  labelHeight: 34,
  gap: 6,
};

/**
 * Computes the bars of a vertical bar chart. Bars are scaled so the largest
 * value fills the plot area; an all-zero (or empty) dataset still produces
 * zero-height bars against a unit scale.
 */
export const barChartGeometry = (
  data: BarDatum[],
  options: BarChartOptions = {},
): BarGeometryItem[] => {
  const opts = { ...DEFAULT_BAR_OPTIONS, ...options };
  const plotWidth = opts.width - opts.padding * 2;
  const plotHeight = opts.height - opts.padding - opts.labelHeight;
  const maxValue = Math.max(1, ...data.map((datum) => datum.value));
  const usableWidth = Math.max(0, plotWidth - opts.gap * Math.max(0, data.length - 1));
  const barWidth = data.length === 0 ? 0 : usableWidth / data.length;

  return data.map((datum, index) => {
    const barHeight = Math.round((datum.value / maxValue) * plotHeight);
    return {
      x: opts.padding + index * (barWidth + opts.gap),
      y: opts.padding + plotHeight - barHeight,
      width: Math.round(barWidth),
      height: barHeight,
      color: BAR_COLOR,
      label: datum.label,
      value: datum.value,
    };
  });
};

/** Escapes text for safe inclusion in hand-written SVG markup. */
export const escapeSvgText = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/**
 * Renders a vertical bar chart as an inline SVG string: one bar per datum
 * with its value above the bar and its (truncated) label below.
 */
export const barChartSvg = (
  data: BarDatum[],
  options: BarChartOptions = {},
): string => {
  const opts = { ...DEFAULT_BAR_OPTIONS, ...options };
  const bars = barChartGeometry(data, options);
  const parts: string[] = [];

  for (const bar of bars) {
    parts.push(
      `<rect x="${bar.x}" y="${bar.y}" width="${Math.max(bar.width, 1)}" ` +
        `height="${bar.height}" rx="2" fill="${bar.color}" role="img" ` +
        `aria-label="${escapeSvgText(`${bar.label}: ${bar.value}`)}"></rect>`,
      `<text x="${bar.x + bar.width / 2}" y="${Math.max(bar.y - 4, 10)}" ` +
        `text-anchor="middle" font-size="11" fill="#334155">${escapeSvgText(
          String(bar.value),
        )}</text>`,
      `<text x="${bar.x + bar.width / 2}" y="${opts.height - 6}" ` +
        `text-anchor="middle" font-size="10" fill="#334155">${escapeSvgText(
          truncateLabel(bar.label),
        )}</text>`,
    );
  }

  return (
    `<svg viewBox="0 0 ${opts.width} ${opts.height}" class="w-full" ` +
    `role="group" aria-label="${escapeSvgText(
      'Bar chart: complaints per university',
    )}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`
  );
};

const truncateLabel = (label: string, maxLength = 12): string =>
  label.length <= maxLength ? label : label.slice(0, maxLength - 1) + '…';

export interface StackedSegment {
  label: string;
  value: number;
  color: string;
}

export interface StackedGeometryItem {
  x: number;
  width: number;
  height: number;
  color: string;
  label: string;
  value: number;
}

export interface StackedBarOptions {
  width?: number;
  height?: number;
  padding?: number;
}

const DEFAULT_STACKED_OPTIONS: Required<StackedBarOptions> = {
  width: 320,
  height: 28,
  padding: 0,
};

/**
 * Computes the segments of a single horizontal stacked bar. Segment widths
 * are proportional to each value's share of the total. A zero total produces
 * no segments (the caller shows an empty state instead).
 */
export const stackedBarGeometry = (
  segments: StackedSegment[],
  options: StackedBarOptions = {},
): StackedGeometryItem[] => {
  const opts = { ...DEFAULT_STACKED_OPTIONS, ...options };
  const innerWidth = opts.width - opts.padding * 2;
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) {
    return [];
  }

  let cursor = opts.padding;
  return segments.map((segment) => {
    const width = (segment.value / total) * innerWidth;
    const item = {
      x: Math.round(cursor),
      width: Math.round(width),
      height: opts.height,
      color: segment.color,
      label: segment.label,
      value: segment.value,
    };
    cursor += width;
    return item;
  });
};

/**
 * Renders a horizontal stacked bar as an inline SVG string with a text legend
 * below (the SVG itself carries only the bar; labels stay in the legend so
 * narrow phone screens keep room).
 */
export const stackedBarSvg = (
  segments: StackedSegment[],
  options: StackedBarOptions = {},
): string => {
  const opts = { ...DEFAULT_STACKED_OPTIONS, ...options };
  const items = stackedBarGeometry(segments, options);
  const rects = items.map(
    (item) =>
      `<rect x="${item.x}" y="0" width="${Math.max(item.width, 1)}" ` +
      `height="${item.height}" fill="${item.color}" role="img" ` +
      `aria-label="${escapeSvgText(`${item.label}: ${item.value}`)}"></rect>`,
  );

  return (
    `<svg viewBox="0 0 ${opts.width} ${opts.height}" class="w-full" ` +
    `role="group" aria-label="${escapeSvgText(
      'Stacked bar chart: complaints by status',
    )}" xmlns="http://www.w3.org/2000/svg">${rects.join('')}</svg>`
  );
};
