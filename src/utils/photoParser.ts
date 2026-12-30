import type { PSM as ReadingMode } from 'tesseract.js';
import { DEFAULT_SHIFT_RULES, MONTH_NAMES_DE } from '../data/defaultShiftRules';
import { DepartmentType, ParsedSchedulePreview } from '../types/schedule';
import {
  detectDepartmentFromText,
  detectMonthAndYear,
  groupItemsIntoRows,
  ICU_SHIFT_CODES,
  parsePlainScheduleText,
  parsePositionedPdfItems,
  PositionedTextItem,
} from './clientScheduleParser';
import { preparePhoto } from './photoImage';
import { layoutPhoto, OcrLine } from './photoLayout';

type Item = PositionedTextItem & { width: number };

/** Two words are in the same row up to this distance, with 10 point text. */
const SAME_ROW = 5;

const LETTERS = /\p{L}{2}/u;

/**
 * Reads the days 1 to 31 of a header row (axis x) or date column (axis y) and
 * fills in those that were misread or missed. Without this a shift would move
 * to the next recognised day.
 */
export function completeDays(items: Item[], axis: 'x' | 'y', lastDay: number): Item[] {
  // Position along the days and across them. Page coordinates grow upwards.
  const along = (i: Item) => (axis === 'x' ? i.x + i.width / 2 : -i.y);
  const across = (i: Item) => (axis === 'x' ? i.y : i.x);
  const tolerance = axis === 'x' ? SAME_ROW : 15;

  const numbers = items
    .filter((i) => /^(0?[1-9]|[12]\d|3[01])\.?$/.test(i.str))
    .map((item) => ({ item, day: parseInt(item.str, 10), at: along(item) }))
    .filter((n) => n.day <= lastDay)
    .sort((a, b) => a.at - b.at);

  // The longest rising sequence of numbers in one line
  let days: typeof numbers = [];
  for (const { item: first } of numbers) {
    const line = numbers.filter(
      (n) => Math.abs(across(n.item) - across(first)) <= tolerance,
    );
    const best: Array<typeof numbers> = [];
    line.forEach((n, k) => {
      const before = best
        .slice(0, k)
        .filter((sequence) => sequence[sequence.length - 1].day < n.day)
        .sort((a, b) => b.length - a.length)[0];
      best.push([...(before ?? []), n]);
      if (best[k].length > days.length) days = best[k];
    });
  }
  if (days.length < 8) return items;
  // A misread number can still fit the order, but not the distances.
  const steps = days
    .slice(1)
    .map((n, k) => (n.at - days[k].at) / (n.day - days[k].day))
    .sort((a, b) => a - b);
  const step = steps[Math.floor(steps.length / 2)];
  days = days.filter((n, k) => {
    const a = days[k - 1] ?? days[k + 1];
    const b = days[k + 1];
    const gap = a !== b && b ? (b.at - a.at) / (b.day - a.day) : step;
    return Math.abs(a.at + gap * (n.day - a.day) - n.at) < 0.4 * gap;
  });

  if (days.length < 8) return items;

  const completed = new Map(days.map((n) => [n.day, n.item]));
  const replaced = new Set<Item>();
  for (let day = 1; day <= lastDay; day++) {
    if (completed.has(day)) continue;
    const a = days.filter((n) => n.day < day).pop();
    const b = days.find((n) => n.day > day);
    const gap = a && b ? (b.at - a.at) / (b.day - a.day) : step;
    const near = a ?? b!;
    const at = near.at + gap * (day - near.day);
    const line = across(near.item);
    const misread = items.find(
      (i) =>
        !days.some((n) => n.item === i) &&
        Math.abs(across(i) - line) <= tolerance &&
        Math.abs(along(i) - at) < 0.4 * gap,
    );
    if (misread) replaced.add(misread);
    const { x, y, width } = near.item;
    completed.set(
      day,
      misread ?? (axis === 'x' ? { str: '', x: at - width / 2, y, width } : { str: '', x, y: -at, width }),
    );
  }
  // Other numbers in this line are words that Tesseract read twice.
  const line = across(days[0].item);
  const inLine = new Set(
    numbers.map((n) => n.item).filter((i) => Math.abs(across(i) - line) <= tolerance),
  );
  return [
    ...items.filter((i) => !inLine.has(i) && !replaced.has(i)),
    ...[...completed].map(([day, item]) => ({
      ...item,
      str: String(day).padStart(2, '0'),
    })),
  ];
}

/** Puts the codes of the ICU plan on the line of the name they belong to. */
function alignIntensiv(items: Item[], lastDay: number): Item[] {
  const completed = completeDays(items, 'x', lastDay);
  const dayRow = completed.filter((i) => /^\d\d$/.test(i.str));
  const first = dayRow.filter((i) => i.str === '01').sort((a, b) => b.y - a.y)[0];
  if (dayRow.length < 15 || !first) return completed;

  const canonical = new Map(
    DEFAULT_SHIFT_RULES.filter((r) => r.department === 'intensiv').map((r) => [
      r.code.toLowerCase(),
      r.code,
    ]),
  );
  const below = completed.filter((i) => i.y < first.y - SAME_ROW);
  // A code such as "U" is sometimes read twice, as "uU".
  const codeOf = (i: Item) =>
    [i.str.toLowerCase(), i.str.toLowerCase().replace(/(.)\1+/g, '$1')].find((c) =>
      ICU_SHIFT_CODES.has(c),
    );
  const isCode = (i: Item) => i.x + i.width / 2 > first.x - 5 && !!codeOf(i);
  const left = below.filter((i) => !isCode(i) && i.x + i.width < first.x);
  // Section labels stand to the left of the names, turned by 90 degrees.
  const starts = left.filter((i) => LETTERS.test(i.str)).map((i) => i.x);
  const nameX = starts.sort((a, b) => a - b)[Math.floor(starts.length / 2)] ?? 0;

  const names: Array<{ y: number; items: Item[] }> = [];
  for (const item of left
    .filter((i) => i.x + i.width > nameX)
    .sort((a, b) => (Math.abs(a.y - b.y) <= SAME_ROW ? a.x - b.x : b.y - a.y))) {
    const row = names[names.length - 1];
    const sameRow = row && row.items[0].y - item.y <= SAME_ROW;
    // "80%" can stand below the name it belongs to.
    const wrapped = row && !LETTERS.test(item.str) && row.items[0].y - item.y <= 15;
    if (sameRow || wrapped) {
      row.items.push(item);
      row.y = (row.items[0].y + item.y) / 2;
    } else {
      names.push({ y: item.y, items: [item] });
    }
  }

  return [
    ...completed.filter((i) => i.y >= first.y - SAME_ROW),
    ...names.map((row) => ({
      ...row.items[0],
      str: row.items.map((i) => i.str).join(' '),
      y: row.y,
    })),
    ...below.filter(isCode).map((code) => {
      const row = [...names].sort(
        (a, b) => Math.abs(a.y - code.y) - Math.abs(b.y - code.y),
      )[0];
      return {
        ...code,
        str: canonical.get(codeOf(code)!) ?? code.str,
        y: row && Math.abs(row.y - code.y) <= 9 ? row.y : code.y,
      };
    }),
  ];
}

/** Drops the words of the duty plan that belong to none of its columns. */
function alignDienst(items: Item[], lastDay: number): Item[] {
  const completed = completeDays(items, 'y', lastDay);
  const backgrounds = items.filter((i) => /hintergrund/i.test(i.str));
  const inRowWith = (a: Item) => (b: Item) => Math.abs(a.y - b.y) <= SAME_ROW;
  const header = items.find(
    (i) => /hausdienst/i.test(i.str) && backgrounds.some(inRowWith(i)),
  );
  if (!header) return completed;
  const background = backgrounds.find(inRowWith(header))!;
  // If the heading "Visite" was not read, its names would count as Hintergrund.
  const hasVisite = items.some(
    (i) => /visite/i.test(i.str) && inRowWith(header)(i),
  );
  const end = hasVisite ? Infinity : background.x + (background.x - header.x) / 2;
  return completed.filter(
    (i) =>
      i.y >= header.y - SAME_ROW ||
      /^\d\d$/.test(i.str) ||
      // To the left are weekdays that were misread, such as "Ssa".
      (i.x + i.width > header.x && i.x < end),
  );
}

/** Joins labels such as "Zimmer 1-4" to one item, as a PDF has them. */
function joinLabels(items: Item[]): Item[] {
  const joined: Item[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const before = joined.find(
      (i) =>
        /^(zimmer|station)/i.test(i.str) &&
        /^\d/.test(item.str) &&
        Math.abs(i.y - item.y) <= SAME_ROW / 2 &&
        item.x - (i.x + i.width) < 10 &&
        item.x > i.x,
    );
    if (before) {
      // In "8 - 10" the dash is a word of its own and gets lost.
      before.str += (/\d$/.test(before.str) ? '-' : ' ') + item.str;
      before.width = item.x + item.width - before.x;
    } else {
      joined.push({ ...item });
    }
  }
  return joined;
}

/** Adds the ICU codes of a second reading where the first one found nothing. */
export function addMissedCodes(lines: OcrLine[], second: OcrLine[]): OcrLine[] {
  const found = lines.flatMap((line) => line.words.map((w) => w.bbox));
  const missed = second.map((line) => ({
    ...line,
    words: line.words.filter(
      ({ text, bbox: b }) =>
        ICU_SHIFT_CODES.has(text.toLowerCase()) &&
        !found.some((f) => f.x0 < b.x1 && b.x0 < f.x1 && f.y0 < b.y1 && b.y0 < f.y1),
    ),
  }));
  return [...lines, ...missed.filter((line) => line.words.length > 0)];
}

/** Turns the words that Tesseract found in a photo into a schedule. */
export function parsePhoto(
  lines: OcrLine[],
  fileName: string,
  hintDepartment?: DepartmentType,
): ParsedSchedulePreview {
  const items = layoutPhoto(lines);
  const text = items.map((i) => i.str).join(' ');
  const department = detectDepartmentFromText(text, hintDepartment);
  const { year, month } = detectMonthAndYear(text, fileName);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const aligned =
    department === 'intensiv'
      ? alignIntensiv(items, lastDay)
      : department === 'kardiologie_dienst'
        ? alignDienst(items, lastDay)
        : joinLabels(items);
  let preview = parsePositionedPdfItems(aligned, fileName, department);
  if (preview.entries.length === 0 && department !== 'kardiologie_dienst') {
    // Not a table, but perhaps a list with a date in every line
    const rows = groupItemsIntoRows(items, SAME_ROW);
    const lineText = rows.map((r) => r.items.map((i) => i.str).join(' ')).join('\n');
    preview = parsePlainScheduleText(lineText, fileName, 'image', department);
  }

  const warnings: string[] = [];
  if (preview.entries.length === 0) {
    warnings.push(
      'Auf diesem Foto wurden keine Dienste erkannt. Fotografieren Sie den ganzen Plan mit Kopfzeile, gerade und bei gutem Licht, oder laden Sie die Originaldatei als PDF oder Excel hoch.',
    );
  } else {
    warnings.push(
      'Beim Foto können einzelne Namen oder Dienste fehlen oder falsch gelesen sein. Vergleichen Sie die Vorschau mit dem Plan.',
    );
    const monthName = MONTH_NAMES_DE[month - 1].toLowerCase();
    if (department !== 'kardiologie_station' && !text.toLowerCase().includes(monthName)) {
      warnings.push(
        `Der Monat war auf dem Foto nicht lesbar. Speichern Sie nur, wenn ${preview.monthLabel} stimmt.`,
      );
    }
  }
  return { ...preview, sourceFormat: 'image', warnings };
}

/** Reads a photo with Tesseract in the browser. */
export async function readPhoto(
  file: Blob,
  fileName: string,
  hintDepartment?: DepartmentType,
): Promise<ParsedSchedulePreview> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const image = await preparePhoto(file);
  // Without these paths the files would come from a CDN, see vite.config.ts.
  const worker = await createWorker('deu', OEM.LSTM_ONLY, {
    workerPath: 'ocr/worker.min.js',
    corePath: 'ocr',
    langPath: 'ocr',
  });
  const read = async (mode: ReadingMode): Promise<OcrLine[]> => {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(
      image,
      { rotateAuto: true },
      { blocks: true },
    );
    return (data.blocks ?? []).flatMap((block) =>
      block.paragraphs.flatMap((paragraph) => paragraph.lines),
    );
  };
  try {
    // Words of a table stand on their own and not in lines of running text.
    const lines = await read(PSM.SPARSE_TEXT);
    const preview = parsePhoto(lines, fileName, hintDepartment);
    if (preview.department !== 'intensiv') return preview;
    // This mode misses single letters such as "U" and "H", another finds them.
    const second = await read(PSM.SINGLE_BLOCK);
    return parsePhoto(addMissedCodes(lines, second), fileName, hintDepartment);
  } finally {
    await worker.terminate();
  }
}
