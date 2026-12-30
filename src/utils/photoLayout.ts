import { PositionedTextItem } from './clientScheduleParser';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The part of a Tesseract line that the layout needs. */
export interface OcrLine {
  baseline: Box;
  rowAttributes: { rowHeight: number };
  words: Array<{ text: string; bbox: Box }>;
}

interface Word {
  str: string;
  left: number;
  width: number;
  /** Position of the baseline, measured downwards. */
  y: number;
}

interface Slope {
  at: number;
  value: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * Fits value = offset + gain * at with the Theil-Sen estimator, which ignores
 * the pairs of words that do not belong to the same row or column.
 */
function fitSlopes(slopes: Slope[]): { offset: number; gain: number } {
  const gains: number[] = [];
  for (const a of slopes) {
    for (const b of slopes) {
      if (b.at > a.at) gains.push((b.value - a.value) / (b.at - a.at));
    }
  }
  const gain = median(gains);
  return { gain, offset: median(slopes.map((s) => s.value - gain * s.at)) };
}

/**
 * Turns recognised words into positioned items like those of a PDF.
 *
 * In a photo taken at an angle the rows of a table are not parallel, but meet
 * in a vanishing point. Their slope then changes linearly with their position,
 * and the same holds for the columns. Both are estimated from neighbouring
 * words and taken out again.
 */
export function layoutPhoto(
  lines: OcrLine[],
): Array<PositionedTextItem & { width: number }> {
  const words: Word[] = lines.flatMap(({ baseline, words: lineWords }) => {
    const slope =
      (baseline.y1 - baseline.y0) / Math.max(1, baseline.x1 - baseline.x0);
    return lineWords.flatMap(({ text, bbox }) => {
      // Table borders are often read as | or ] next to a word.
      // German has no i without a dot, the dot was just too faint.
      const str = text
        .replace(/^[^\p{L}\d(]+|[^\p{L}\d).%]+$/gu, '')
        .replaceAll('ı', 'i');
      if (!str) return [];
      const width = bbox.x1 - bbox.x0;
      const y = baseline.y0 + slope * (bbox.x0 + width / 2 - baseline.x0);
      return [{ str, left: bbox.x0, width, y }];
    });
  });
  if (words.length === 0) return [];

  const height = median(lines.map((line) => line.rowAttributes.rowHeight));
  const originX = median(words.map((w) => w.left));
  const originY = median(words.map((w) => w.y));

  // Neighbours to the right in the same row
  const rowSlopes = words.flatMap((word) => {
    const next = words
      .filter(
        (w) =>
          w.left > word.left + word.width &&
          Math.abs(w.y - word.y) < Math.max(height / 2, 0.08 * (w.left - word.left)),
      )
      .sort((a, b) => a.left - b.left)[0];
    if (!next || next.left - word.left < 2 * height) return [];
    const value = (next.y - word.y) / (next.left - word.left);
    return [{ at: word.y - value * (word.left - originX), value }];
  });
  const rowFit = fitSlopes(rowSlopes);
  const straightY = (w: Word) => {
    const dx = w.left + w.width / 2 - originX;
    return (w.y - rowFit.offset * dx) / (1 + rowFit.gain * dx);
  };

  // Neighbours below that start at the same place
  const columnSlopes = words.flatMap((word) => {
    const next = words
      .filter(
        (w) =>
          w.y > word.y + height &&
          w.y < word.y + 6 * height &&
          Math.abs(w.left - word.left) < height,
      )
      .sort((a, b) => a.y - b.y)[0];
    if (!next) return [];
    const value = (next.left - word.left) / (next.y - word.y);
    return [{ at: word.left - value * (word.y - originY), value }];
  });
  const columnFit = fitSlopes(columnSlopes);

  // The parsers expect the size of a printed page with 10 point text.
  const scale = 10 / height;
  return words.map((w) => {
    const dy = w.y - originY;
    const left =
      (w.left - columnFit.offset * dy) / (1 + columnFit.gain * dy);
    return {
      str: w.str,
      x: left * scale,
      y: -straightY(w) * scale,
      width: w.width * scale,
    };
  });
}
