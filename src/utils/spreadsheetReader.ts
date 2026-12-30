import * as XLSX from 'xlsx';

export interface SheetCell {
  /** Dates always read dd.mm.yyyy, whatever the format of the cell. */
  text: string;
  isoDate?: string;
  /** The cell belongs to a merged area that spans several rows. */
  mergedDown?: boolean;
}

export interface SheetTable {
  name: string;
  /** Rows with content only. Every row has the same number of cells. */
  rows: SheetCell[][];
}

function toIsoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

/** Matches weekdays only, not names that start like one, such as Moser. */
export const WEEKDAY =
  '(?:Mo(?:ntag)?|Di(?:enstag)?|Mi(?:ttwoch)?|Do(?:nnerstag)?|Fr(?:eitag)?|Sa(?:mstag)?|So(?:nntag)?)\\b\\.?,?';
const GERMAN_DATE = new RegExp(
  `^(?:${WEEKDAY}\\s*)?(\\d{1,2})\\.\\s*(\\d{1,2})\\.\\s*(\\d{4}|\\d{2})$`,
  'i',
);

/** Reads 2026-07-05, 05.07.2026 and 5.7.26, with or without a weekday in front. */
export function parseDateText(text: string): string | null {
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (iso) return toIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const german = text.match(GERMAN_DATE);
  if (!german) return null;
  const year = Number(german[3]);
  return toIsoDate(
    year < 100 ? 2000 + year : year,
    Number(german[2]),
    Number(german[1]),
  );
}

/** True for number formats such as dd.mm.yyyy, ignoring quoted text and colours. */
function isDateFormat(format: string): boolean {
  return /[dy]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
}

function readCell(cell: XLSX.CellObject, date1904: boolean): SheetCell | null {
  // Excel counts days. 25569 is 1 January 1970, and 36526 is 1 January 2000:
  // smaller numbers are days typed as 1 to 31 with a date format. 73051 is 2100.
  if (cell.t === 'n' && isDateFormat(String(cell.z ?? ''))) {
    const serial = Math.floor(Number(cell.v)) + (date1904 ? 1462 : 0);
    if (serial >= 36526 && serial < 73051) {
      const isoDate = new Date((serial - 25569) * 86400000)
        .toISOString()
        .slice(0, 10);
      return { text: isoDate.split('-').reverse().join('.'), isoDate };
    }
  }
  const text = String(cell.w ?? cell.v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
  if (!text) return null;
  return { text, isoDate: parseDateText(text) ?? undefined };
}

function readTable(sheet: XLSX.WorkSheet, date1904: boolean): SheetCell[][] {
  const rows: SheetCell[][] = [];
  let width = 0;
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith('!')) continue;
    const value = readCell(cell, date1904);
    if (!value) continue;
    const { r, c } = XLSX.utils.decode_cell(address);
    (rows[r] ??= [])[c] = value;
    width = Math.max(width, c + 1);
  }

  // Excel keeps the value of a merged area in its first cell only.
  for (const { s, e } of sheet['!merges'] ?? []) {
    const origin = rows[s.r]?.[s.c];
    if (!origin) continue;
    const value = { ...origin, mergedDown: e.r > s.r };
    for (let r = s.r; r <= Math.min(e.r, rows.length - 1); r++) {
      for (let c = s.c; c <= Math.min(e.c, width - 1); c++) {
        (rows[r] ??= [])[c] = value;
      }
    }
  }

  return rows
    .filter(Boolean)
    .map((row) =>
      Array.from({ length: width }, (_, c) => row[c] ?? { text: '' }),
    );
}

/** German Excel saves CSV files as Windows-1252 unless told otherwise. */
function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function readWorkbook(bytes: Uint8Array, fileName: string): XLSX.WorkBook {
  try {
    // `raw` keeps CSV values as text. Otherwise 05.07.2026 would become May 7th.
    return fileName.toLowerCase().endsWith('.csv')
      ? XLSX.read(decodeCsv(bytes), { type: 'string', raw: true })
      : XLSX.read(bytes, { type: 'array', cellNF: true });
  } catch (cause) {
    throw new Error(
      `„${fileName}“ kann nicht geöffnet werden. Falls die Datei ein Kennwort hat, speichern Sie sie ohne Kennwort und laden Sie sie erneut hoch.`,
      { cause },
    );
  }
}

export function readSpreadsheet(
  bytes: Uint8Array,
  fileName: string,
): SheetTable[] {
  const workbook = readWorkbook(bytes, fileName);
  const date1904 = workbook.Workbook?.WBProps?.date1904 ?? false;
  return workbook.SheetNames.map((name) => ({
    name,
    rows: readTable(workbook.Sheets[name], date1904),
  }));
}
