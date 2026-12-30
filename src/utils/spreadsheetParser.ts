import {
  DepartmentType,
  ParsedSchedulePreview,
  RawShiftEntry,
} from '../types/schedule';
import {
  DEFAULT_SHIFT_RULES,
  DEPARTMENT_LABELS,
  MONTH_NAMES_DE,
} from '../data/defaultShiftRules';
import {
  detectDepartmentFromText,
  detectMonthAndYear,
  ICU_SHIFT_CODES,
  parseIntensivPositioned,
  parseKardDienstPositioned,
  parseKardStationPositioned,
  parsePlainScheduleText,
  PositionedTextItem,
  STATION_AREAS,
} from './clientScheduleParser';
import { addDaysToIsoDate, extractDoctorsFromCell } from './shiftEngine';
import {
  readSpreadsheet,
  SheetCell,
  SheetTable,
  WEEKDAY,
} from './spreadsheetReader';

interface ParsedTable {
  department: DepartmentType;
  year: number;
  month: number;
  entries: RawShiftEntry[];
  warnings: string[];
}

const LIST_COLUMNS = {
  date: ['datum', 'date'],
  doctor: ['arzt', 'doctor', 'name'],
  code: ['dienst', 'code', 'schicht'],
  subArea: ['bereich', 'subarea'],
  department: ['abteilung', 'department'],
};

function isBlank(text: string): boolean {
  return /^[-–—\s]*$/.test(text);
}

function monthLabel(year: number, month: number): string {
  return `${MONTH_NAMES_DE[month - 1]} ${year}`;
}

function mostFrequent<T>(values: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function mostFrequentMonth(
  isoDates: string[],
): { year: number; month: number } | null {
  const period = mostFrequent(isoDates.map((date) => date.slice(0, 7)));
  if (!period) return null;
  const [year, month] = period.split('-').map(Number);
  return { year, month };
}

function departmentFromLabel(label: string): DepartmentType | undefined {
  // "Intensivstation" also contains "station", so it has to come first.
  if (/intensiv|\bits\b/i.test(label)) return 'intensiv';
  if (/station/i.test(label)) return 'kardiologie_station';
  if (/kard|\bmed\b/i.test(label)) return 'kardiologie_dienst';
  return undefined;
}

function departmentFromCode(code: string): DepartmentType | undefined {
  return DEFAULT_SHIFT_RULES.find(
    (rule) => rule.code.toLowerCase() === code.toLowerCase(),
  )?.department;
}

// --- List: one row per shift with the columns Datum, Arzt and Dienst ---

function parseList(
  { rows }: SheetTable,
  hintDepartment?: DepartmentType,
): ParsedTable | null {
  let columns: Record<keyof typeof LIST_COLUMNS, number> | undefined;
  const headerIndex = rows.findIndex((row) => {
    const headers = row.map((cell) => cell.text.toLowerCase());
    const find = (names: string[]) =>
      headers.findIndex((header) => names.includes(header));
    columns = {
      date: find(LIST_COLUMNS.date),
      doctor: find(LIST_COLUMNS.doctor),
      code: find(LIST_COLUMNS.code),
      subArea: find(LIST_COLUMNS.subArea),
      department: find(LIST_COLUMNS.department),
    };
    return columns.date >= 0 && columns.doctor >= 0 && columns.code >= 0;
  });
  if (headerIndex < 0 || !columns) return null;

  const { date, doctor, code, subArea, department } = columns;
  let unreadable = 0;
  const shifts: Array<{
    department?: DepartmentType;
    entries: RawShiftEntry[];
  }> = [];

  for (const row of rows.slice(headerIndex + 1)) {
    const codeText = row[code].text.replace(/\n/g, ' ');
    if (isBlank(row[doctor].text) || isBlank(codeText)) continue;
    const isoDate = row[date].isoDate;
    const doctors = extractDoctorsFromCell(
      row[doctor].text.replace(/\n(?=\()/g, ' ').replace(/\n/g, '/'),
    );
    if (!isoDate || doctors.length === 0) {
      unreadable++;
      continue;
    }
    shifts.push({
      department: departmentFromLabel(row[department]?.text ?? ''),
      entries: doctors.map((doc) => ({
        date: isoDate,
        doctorRaw: doc.raw,
        doctorNormalized: doc.name,
        code: codeText,
        subArea:
          [row[subArea]?.text, doc.subNote].filter(Boolean).join(' · ') ||
          undefined,
      })),
    });
  }

  const warnings: string[] = [];
  if (unreadable > 0) {
    warnings.push(
      `${unreadable === 1 ? '1 Zeile wurde' : `${unreadable} Zeilen wurden`} übersprungen, weil Datum oder Name nicht lesbar ist. Das Datum muss z. B. 05.07.2026 lauten.`,
    );
  }

  // A plan belongs to one department, because each has its own shift times.
  const named = shifts.flatMap((shift) => shift.department ?? []);
  const plan =
    hintDepartment ??
    mostFrequent(named) ??
    mostFrequent(
      shifts.flatMap((s) => departmentFromCode(s.entries[0].code) ?? []),
    ) ??
    'intensiv';
  let kept = shifts;
  if (new Set(named).size > 1 && named.includes(plan)) {
    kept = shifts.filter((s) => (s.department ?? plan) === plan);
    warnings.push(
      `Die Datei enthält mehrere Abteilungen. Gelesen wurde nur ${DEPARTMENT_LABELS[plan]}. Laden Sie die Datei für die anderen erneut hoch und wählen Sie dabei die Abteilung aus.`,
    );
  }

  const entries = kept.flatMap((shift) => shift.entries);
  const period = mostFrequentMonth(entries.map((entry) => entry.date));
  if (!period) return { department: plan, year: 0, month: 0, entries, warnings };

  // Weekly plans run a few days into the neighbouring months.
  const firstDay = `${period.year}-${String(period.month).padStart(2, '0')}-01`;
  const from = addDaysToIsoDate(firstDay, -7);
  const to = addDaysToIsoDate(firstDay, 37);
  if (entries.some((entry) => entry.date < from || entry.date > to)) {
    warnings.push(
      `Die Datei enthält mehrere Monate, wird aber als Plan für ${monthLabel(period.year, period.month)} gespeichert. Laden Sie besser pro Monat eine Datei hoch.`,
    );
  }
  return { department: plan, ...period, entries, warnings };
}

// --- Grid: the printed layouts of the three departments ---

// Cells sit exactly on their column, so a neighbouring column never matches.
const COLUMN_WIDTH = 200;
const ROW_HEIGHT = 20;
const WEEKDAYS = new RegExp(`\\b${WEEKDAY}`, 'gi');

/** Splits stacked names. A line in brackets belongs to the line above it. */
function splitLines(text: string): string[] {
  return text.split(/\n(?!\s*\()/).map((line) => line.replace(/\n/g, ' ').trim());
}

/** The day of the month in "1", "01.", "Mi 01." or a date of the plan's month. */
function readDay(
  cell: SheetCell,
  period: { year: number; month: number },
): string | null {
  const short = cell.text
    .replace(WEEKDAYS, '')
    .trim()
    .match(/^(\d{1,2})\.?(?:\s*(\d{1,2})\.)?$/);
  const [day, month, year] = cell.isoDate
    ? cell.isoDate.split('-').reverse().map(Number)
    : [Number(short?.[1]), Number(short?.[2] ?? period.month), period.year];
  return day >= 1 && day <= 31 && month === period.month && year === period.year
    ? String(day).padStart(2, '0')
    : null;
}

function countDays(
  cells: SheetCell[],
  period: { year: number; month: number },
): number {
  return new Set(cells.flatMap((cell) => readDay(cell, period) ?? [])).size;
}

function indexOfMax(values: number[]): number {
  return values.indexOf(Math.max(...values));
}

class GridLayout {
  readonly items: PositionedTextItem[] = [];
  private y = 0;

  /** Adds a row and returns its position. */
  addRow(texts: Array<string | null>): number {
    this.y -= ROW_HEIGHT;
    texts.forEach((str, column) => {
      if (str) {
        this.items.push({ str, x: column * COLUMN_WIDTH, y: this.y, width: 0 });
      }
    });
    return this.y;
  }

  /** Moves the next row out of reach of the header, which spans up to 35 units. */
  endHeader(): void {
    this.y -= 2 * ROW_HEIGHT;
  }

  /** Adds one row per line of the values and repeats the labels in each. */
  addLines(labels: Array<string | null>, values: string[]): number[] {
    const lines = values.map(splitLines);
    const count = Math.max(1, ...lines.map((line) => line.length));
    return Array.from({ length: count }, (_, i) =>
      this.addRow([...labels, ...lines.map((line) => line[i] ?? null)]),
    );
  }
}

function oneLine(cell: SheetCell): string {
  return cell.text.replace(/\n/g, ' ');
}

function parseIntensivGrid(
  rows: SheetCell[][],
  period: { year: number; month: number },
): Pick<ParsedTable, 'entries' | 'warnings'> {
  const headerIndex = indexOfMax(rows.map((row) => countDays(row, period)));
  const days = rows[headerIndex].map((cell) => readDay(cell, period));
  const firstDay = days.findIndex(Boolean);
  if (firstDay < 1) return { entries: [], warnings: [] };

  // Names differ from row to row. Section headings and percentages repeat.
  const body = rows.slice(headerIndex + 1);
  const isVisite = (cell: SheetCell) => /intensiv-visite/i.test(cell.text);
  const isLabel = (cell: SheetCell) =>
    !isBlank(cell.text) && !/^\d+$/.test(cell.text) && !isVisite(cell);
  const distinct = days.slice(0, firstDay).map((_, c) => {
    const labels = body.map((row) => row[c]).filter(isLabel);
    const single = labels.filter((cell) => !cell.mergedDown);
    return new Set((single.length > 0 ? single : labels).map(oneLine)).size;
  });
  const isNameColumn = distinct.map((n) => n > Math.max(...distinct) / 2);

  const layout = new GridLayout();
  layout.addRow(days);
  const unknownCodes = new Set<string>();
  let inVisiteSection = false;

  for (const row of body) {
    // The parser takes this heading from a row of its own.
    if (!inVisiteSection && row.some(isVisite)) {
      inVisiteSection = true;
      layout.addRow(['Intensiv-Visite']);
    }
    const names = row
      .slice(0, firstDay)
      .map((cell, c) => (isNameColumn[c] && isLabel(cell) ? oneLine(cell) : null));
    if (!names.some(Boolean)) continue;

    const values = row
      .slice(firstDay)
      .map((cell, i) => (days[firstDay + i] ? cell.text : ''));
    layout.addLines(names, values);
    for (const code of values.flatMap(splitLines)) {
      if (
        /^[A-Za-zÄÖÜäöüß]{1,6}$/.test(code) &&
        !/^(Mo|Di|Mi|Do|Fr|Sa|So|x)$/i.test(code) &&
        !ICU_SHIFT_CODES.has(code.toLowerCase())
      ) {
        unknownCodes.add(code);
      }
    }
  }

  return {
    entries: parseIntensivPositioned(layout.items, period.year, period.month),
    warnings:
      unknownCodes.size > 0
        ? [
            `Unbekannte Kürzel wurden übersprungen: ${[...unknownCodes].join(', ')}.`,
          ]
        : [],
  };
}

function parseDienstGrid(
  rows: SheetCell[][],
  period: { year: number; month: number },
): Pick<ParsedTable, 'entries' | 'warnings'> {
  const isShift = (cell: SheetCell) =>
    /hausdienst|hintergrund|visite/i.test(cell.text);
  const headerIndex = rows.findIndex(
    (row) =>
      // Two separate cells, so that a title naming both does not match.
      row.some((cell) => /^(?!.*hintergrund).*hausdienst/i.test(oneLine(cell))) &&
      row.some((cell) => /^(?!.*hausdienst).*hintergrund/i.test(oneLine(cell))),
  );
  if (headerIndex < 0) return { entries: [], warnings: [] };

  const header = rows[headerIndex];
  const body = rows.slice(headerIndex + 1);
  const dayColumn = indexOfMax(
    header.map((_, c) => countDays(body.map((row) => row[c]), period)),
  );

  const layout = new GridLayout();
  layout.addRow(header.map((cell) => (isShift(cell) ? oneLine(cell) : null)));
  for (const row of body) {
    const day = readDay(row[dayColumn], period);
    if (!day) continue;
    const lines = row.map((cell, c) =>
      isShift(header[c]) ? splitLines(cell.text) : [],
    );
    const count = Math.max(1, ...lines.map((line) => line.length));
    for (let i = 0; i < count; i++) {
      layout.addRow(
        lines.map((line, c) => (c === dayColumn ? day : (line[i] ?? null))),
      );
    }
  }
  return {
    entries: parseKardDienstPositioned(
      layout.items,
      period.year,
      period.month,
    ),
    warnings: [],
  };
}

/** True for the dates of the weeks, false for a name with a note like "(08.07.)". */
function isDateRow(cells: SheetCell[]): boolean {
  const filled = cells.filter((cell) => !isBlank(cell.text));
  return (
    filled.length > 0 &&
    filled.every(
      ({ text }) =>
        /\d\.\s*\d{1,2}\./.test(text) &&
        !/[a-zäöüß]/i.test(
          text.replace(WEEKDAYS, '').replace(/\b(?:vom|von|bis|ab)\b/gi, ''),
        ),
    )
  );
}

function parseStationGrid(
  rows: SheetCell[][],
  period: { year: number; month: number },
): Pick<ParsedTable, 'entries' | 'warnings'> {
  // "28", "KW 28" or "KW 28" with the dates of the week below it
  const readWeek = (cell: SheetCell) =>
    cell.text.match(/^(?:KW\s*)?(\d{1,2})(?:\.?\s*KW)?(?:\n([\s\S]+))?$/i);
  const headerIndex = rows.findIndex(
    (row) => row.filter((cell) => readWeek(cell)).length >= 3,
  );
  if (headerIndex < 0) return { entries: [], warnings: [] };

  const weeks = rows[headerIndex].map(readWeek);
  const firstWeek = weeks.findIndex(Boolean);
  const layout = new GridLayout();
  layout.addRow(
    weeks.map((week, c) => week?.[1] ?? (c < firstWeek ? 'Kalenderwoche' : null)),
  );
  const body = rows.slice(headerIndex + 1);
  if (weeks.some((week) => week?.[2])) {
    layout.addRow(weeks.map((week) => week?.[2]?.replace(/\n/g, ' ') ?? null));
  } else if (body.length > 0 && isDateRow(body[0].slice(firstWeek))) {
    layout.addRow(body.shift()!.map(oneLine));
  }
  layout.endHeader();

  const areaOfRow = new Map<number, string>();
  let area: string | undefined;
  for (const row of body) {
    const labels = row.slice(0, firstWeek).map(oneLine);
    const ownLabel = [...new Set(labels)]
      .join(' ')
      .replace(/Zimmer[\s\d–-]*/gi, '')
      .trim();
    if (/[a-zäöü]{2}/i.test(ownLabel)) {
      area =
        STATION_AREAS.find(([pattern]) => pattern.test(ownLabel))?.[1] ??
        ownLabel;
    }
    const values = row.slice(firstWeek).map((cell) => cell.text);
    for (const y of layout.addLines(labels, values)) {
      if (area) areaOfRow.set(y, area);
    }
  }
  return {
    entries: parseKardStationPositioned(
      layout.items,
      period.year,
      period.month,
      areaOfRow,
    ),
    warnings: [],
  };
}

function parseGrid(
  { name, rows }: SheetTable,
  fileName: string,
  hintDepartment?: DepartmentType,
): ParsedTable | null {
  if (rows.length === 0) return null;
  const text = [name, ...rows.flat().map(oneLine)].filter(Boolean).join(' ');
  const department = detectDepartmentFromText(text, hintDepartment);
  const dates = rows.flat().flatMap((cell) => cell.isoDate ?? []);

  if (department === 'kardiologie_station') {
    // The first week may start in the month before, so a month name counts more.
    const namesMonth = MONTH_NAMES_DE.some((month) => text.includes(month));
    const period =
      (!namesMonth && mostFrequentMonth(dates)) ||
      detectMonthAndYear(text, fileName);
    return { department, ...period, ...parseStationGrid(rows, period) };
  }
  // Day by day plans with real dates state their month most reliably.
  const period =
    (dates.length >= 5 && mostFrequentMonth(dates)) ||
    detectMonthAndYear(text, fileName);
  return {
    department,
    ...period,
    ...(department === 'intensiv' ? parseIntensivGrid : parseDienstGrid)(
      rows,
      period,
    ),
  };
}

// --- Entry points ---

function toPreview(
  tables: Array<{ name: string; parsed: ParsedTable | null }>,
  fileName: string,
): ParsedSchedulePreview | null {
  const found = tables.filter(({ parsed }) => parsed && parsed.entries.length > 0);
  if (found.length === 0) return null;
  const { department, year, month, entries, warnings } = found[0].parsed!;
  if (found.length > 1) {
    warnings.push(
      `Gelesen wurde nur das Tabellenblatt „${found[0].name}“. Speichern Sie die anderen Blätter mit Diensten als eigene Dateien und laden Sie sie einzeln hoch.`,
    );
  }
  return {
    department,
    departmentLabel: DEPARTMENT_LABELS[department],
    year,
    month,
    monthLabel: monthLabel(year, month),
    fileName,
    sourceFormat: fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx',
    doctors: [...new Set(entries.map((e) => e.doctorNormalized))].sort((a, b) =>
      a.localeCompare(b, 'de'),
    ),
    entries,
    warnings,
  };
}

/** Reads files with one row per shift. Returns null for any other layout. */
export function parseSpreadsheetList(
  bytes: Uint8Array,
  fileName: string,
  hintDepartment?: DepartmentType,
): ParsedSchedulePreview | null {
  return toPreview(
    readSpreadsheet(bytes, fileName).map((table) => ({
      name: table.name,
      parsed: parseList(table, hintDepartment),
    })),
    fileName,
  );
}

/** Reads lists and the grid layouts of the three departments. */
export function parseSpreadsheet(
  bytes: Uint8Array,
  fileName: string,
  hintDepartment?: DepartmentType,
): ParsedSchedulePreview {
  const tables = readSpreadsheet(bytes, fileName);
  const parsed = tables.map((table) => ({
    name: table.name,
    parsed:
      parseList(table, hintDepartment) ??
      parseGrid(table, fileName, hintDepartment),
  }));
  const preview = toPreview(parsed, fileName);
  if (preview) return preview;

  // A single column is text pasted from another document.
  const lines = tables.flatMap(({ rows }) =>
    rows[0]?.length === 1 ? rows.map(([cell]) => cell.text) : [],
  );
  const sourceFormat = fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
  const plain = parsePlainScheduleText(
    lines.join('\n'),
    fileName,
    sourceFormat,
    hintDepartment,
  );
  if (plain.entries.length > 0) return plain;
  return {
    ...plain,
    warnings: [
      parsed.flatMap((table) => table.parsed?.warnings ?? [])[0] ??
        'In dieser Datei wurden keine Dienste erkannt. Möglich sind der Dienstplan als Tabelle oder eine Liste mit den Spalten Datum, Arzt und Dienst.',
    ],
  };
}
