import * as XLSX from 'xlsx';
import {
  DepartmentType,
  ParsedSchedulePreview,
  RawShiftEntry,
  SchedulePlan,
} from '../types/schedule';
import {
  DEPARTMENT_LABELS,
  MONTH_NAMES_DE,
} from '../data/defaultShiftRules';
import {
  addDaysToIsoDate,
  extractDoctorsFromCell,
  normalizeDoctorName,
} from './shiftEngine';

export interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
}

const ICU_SHIFT_CODES = new Set([
  'fost',
  'fwest',
  'fs',
  'sost',
  'swest',
  'nost',
  'nwest',
  'ot',
  'ots',
  'otc',
  'v',
  'h',
  'na',
  'adm',
  'fb',
  'za',
  'cpr',
  'u',
  'wf',
  'ez',
  'b',
  'k',
]);

const MONTH_NAME_MAP: Record<string, number> = {
  januar: 1,
  jan: 1,
  februar: 2,
  feb: 2,
  märz: 3,
  maerz: 3,
  mrz: 3,
  april: 4,
  apr: 4,
  mai: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  oktober: 10,
  okt: 10,
  november: 11,
  nov: 11,
  dezember: 12,
  dez: 12,
};

function detectMonthAndYear(
  fullText: string,
  fileName: string
): { year: number; month: number } {
  const lower = fullText.toLowerCase();
  let textMonth: number | null = null;
  let textYear: number | null = null;
  let fileMonth: number | null = null;
  let fileYear: number | null = null;

  // 1. Look for "Monat YYYY" in text (e.g. "Januar 2027", "Dezember 2027")
  // Do NOT return immediately — always cross-check with actual weekday calendar alignment
  // because PDF headers occasionally contain year typos (e.g. "Dezember 2027" on a Dec 2026 plan).
  for (const [name, num] of Object.entries(MONTH_NAME_MAP)) {
    const regex = new RegExp(`\\b${name}\\s+(20\\d{2})\\b`, 'i');
    const match = lower.match(regex);
    if (match) {
      textMonth = num;
      textYear = Number(match[1]);
      break;
    }
  }

  // 2. Look for month name alone in text (e.g. "Januar", "Dezember" in Stationsbesetzung)
  if (!textMonth) {
    for (const [name, num] of Object.entries(MONTH_NAME_MAP)) {
      if (name.length >= 4 && new RegExp(`\\b${name}\\b`, 'i').test(lower)) {
        textMonth = num;
        break;
      }
    }
  }

  // 3. Check for explicit dd.mm.yy or dd.mm.yyyy dates inside text
  const fullDateMatch = fullText.match(/\b\d{2}\.(\d{2})\.(20\d{2}|\d{2})\b/);
  if (fullDateMatch) {
    const yRaw = fullDateMatch[2];
    if (!textYear) {
      textYear = yRaw.length === 2 ? 2000 + Number(yRaw) : Number(yRaw);
    }
    if (!textMonth) textMonth = Number(fullDateMatch[1]);
  }

  // 4. Check filename patterns — tolerate spaces, hyphens, underscores, or dots:
  //    e.g. "Stationsplan 01-27.pdf", "Stationsplan_01-27.pdf", "Dienstplan12-2025.pdf"
  const fn4 = fileName.match(/(?:^|[\s_-]|[^\d])(\d{1,2})[-_.](20\d{2})(?:[^0-9]|$)/);
  if (fn4) {
    const mCand = Number(fn4[1]);
    const yCand = Number(fn4[2]);
    if (mCand >= 1 && mCand <= 12) fileMonth = mCand;
    if (yCand >= 2020 && yCand <= 2035) fileYear = yCand;
  } else {
    const fn2 = fileName.match(/(?:^|[\s_-])(\d{1,2})[-_.](\d{2})(?:[^0-9]|$)/);
    if (fn2) {
      const mCand = Number(fn2[1]);
      const yCand = 2000 + Number(fn2[2]);
      if (mCand >= 1 && mCand <= 12) fileMonth = mCand;
      if (yCand >= 2020 && yCand <= 2035) fileYear = yCand;
    }
  }

  const now = new Date();
  const detectedMonth = textMonth ?? fileMonth ?? now.getMonth() + 1;
  let detectedYear = textYear ?? fileYear ?? now.getFullYear();

  // Build ordered unique candidate years prioritizing filename & text hints, then nearby years
  const baseCandidates = [
    fileYear,
    textYear,
    now.getFullYear(),
    now.getFullYear() + 1,
    now.getFullYear() - 1,
    2026,
    2027,
    2025,
    2028,
    2024,
  ].filter((y): y is number => typeof y === 'number' && y >= 2020 && y <= 2035);
  const candidateYears = Array.from(new Set(baseCandidates));

  // 5a. Weekday cross-check for MED I Dienstplan ("01. Di.", "01. Fr.", etc.)
  const firstDayWdMatch = fullText.match(/\b01\.?\s*(Mo|Di|Mi|Do|Fr|Sa|So)\./i);
  if (firstDayWdMatch && detectedMonth) {
    const wdMap: Record<string, number> = {
      so: 0,
      mo: 1,
      di: 2,
      mi: 3,
      do: 4,
      fr: 5,
      sa: 6,
    };
    const expectedWd = wdMap[firstDayWdMatch[1].toLowerCase()];
    for (const cy of candidateYears) {
      const actualWd = new Date(Date.UTC(cy, detectedMonth - 1, 1)).getUTCDay();
      if (actualWd === expectedWd) {
        detectedYear = cy;
        return { year: detectedYear, month: detectedMonth };
      }
    }
  }

  // 5b. Monday cross-check for Stationsbesetzung week ranges ("04.01. – 08.01.", "07.12. – 11.12.")
  // Every weekly column in a Stationsbesetzung starts on a Monday (UTC day === 1) and spans 4 days to Friday.
  const weekRangeMatches = Array.from(
    fullText.matchAll(/\b(\d{2})\.(\d{2})\.\s*[-–—]\s*(\d{2})\.(\d{2})\./g)
  );
  if (weekRangeMatches.length > 0 && detectedMonth) {
    // Prefer a week range whose start date falls inside detectedMonth
    const anchorMatch =
      weekRangeMatches.find((m) => Number(m[2]) === detectedMonth) ??
      weekRangeMatches[0];
    const startDay = Number(anchorMatch[1]);
    const startMonth = Number(anchorMatch[2]);
    if (startDay >= 1 && startDay <= 31 && startMonth >= 1 && startMonth <= 12) {
      for (const cy of candidateYears) {
        // Adjust anchor year if anchor week starts in Dec for a Jan plan or Jan for a Dec plan
        let anchorYear = cy;
        if (detectedMonth === 1 && startMonth === 12) anchorYear = cy - 1;
        else if (detectedMonth === 12 && startMonth === 1) anchorYear = cy + 1;

        const actualDow = new Date(
          Date.UTC(anchorYear, startMonth - 1, startDay)
        ).getUTCDay();
        if (actualDow === 1) {
          detectedYear = cy;
          return { year: detectedYear, month: detectedMonth };
        }
      }
    }
  }

  return {
    year: detectedYear,
    month: detectedMonth,
  };
}

function detectDepartmentFromText(
  fullText: string,
  hint?: DepartmentType
): DepartmentType {
  if (hint) return hint;
  const lower = fullText.toLowerCase();
  if (
    lower.includes('stationsbesetzung') ||
    lower.includes('kalenderwoche') ||
    lower.includes('station 7')
  ) {
    return 'kardiologie_station';
  }
  if (
    lower.includes('dienstplan med i') ||
    (lower.includes('hausdienst') && lower.includes('hintergrund'))
  ) {
    return 'kardiologie_dienst';
  }
  return 'intensiv';
}

function groupItemsIntoRows(
  items: PositionedTextItem[],
  yTolerance = 4.5
): Array<{ y: number; items: PositionedTextItem[] }> {
  const sorted = [...items]
    .filter((i) => i.str.trim().length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: Array<{ y: number; items: PositionedTextItem[] }> = [];
  for (const item of sorted) {
    const existing = rows.find((r) => Math.abs(r.y - item.y) <= yTolerance);
    if (existing) {
      existing.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
  }
  return rows;
}

function findNearestColumn<T>(
  x: number,
  columns: Array<{ x: number; value: T }>,
  maxDistance: number
): T | null {
  let best: { dist: number; value: T } | null = null;
  for (const col of columns) {
    const dist = Math.abs(col.x - x);
    if (dist <= maxDistance && (!best || dist < best.dist)) {
      best = { dist, value: col.value };
    }
  }
  return best ? best.value : null;
}

/**
 * Parses Intensivstation positioned PDF items into RawShiftEntry[]
 */
function parseIntensivPositioned(
  items: PositionedTextItem[],
  year: number,
  month: number
): RawShiftEntry[] {
  const rows = groupItemsIntoRows(items, 4);

  // Locate the day header row containing "01", "02", ..., "28"
  let dayHeaderRow: { y: number; items: PositionedTextItem[] } | null = null;
  for (const row of rows) {
    const dayTokens = row.items.filter((it) =>
      /^(0[1-9]|[12]\d|3[01])$/.test(it.str.trim())
    );
    if (dayTokens.length >= 15) {
      dayHeaderRow = row;
      break;
    }
  }
  if (!dayHeaderRow) return [];

  const dayColumns = dayHeaderRow.items
    .filter((it) => /^(0[1-9]|[12]\d|3[01])$/.test(it.str.trim()))
    .map((it) => ({
      x: it.x + (it.width ?? 10) / 2,
      value: Number(it.str.trim()),
    }));

  if (dayColumns.length < 2) return [];
  const avgColGap =
    (dayColumns[dayColumns.length - 1].x - dayColumns[0].x) /
    (dayColumns.length - 1);
  const firstDayX = dayColumns[0].x;
  const maxDist = Math.max(avgColGap * 0.6, 12);

  const mm = String(month).padStart(2, '0');
  const entries: RawShiftEntry[] = [];
  const seen = new Set<string>();
  let inVisiteSection = false;

  for (const row of rows) {
    if (row.y >= dayHeaderRow.y - 2) continue;

    const rowText = row.items.map((i) => i.str.trim()).join(' ');
    if (/intensiv-visite/i.test(rowText)) {
      inVisiteSection = true;
      continue;
    }

    // Leftmost items before column 01 form the doctor's name
    const nameItems = row.items.filter((it) => it.x < firstDayX - avgColGap * 0.55);
    if (nameItems.length === 0) continue;

    // Exclude rotated vertical section labels ("Oberärzte", "Assistenten", "Visite")
    const doctorRaw = nameItems
      .map((it) => it.str.trim())
      .filter((s) => !/^(oberärzte|assistenten|visite|med\s*i)$/i.test(s))
      .join(' ')
      .trim();

    if (!doctorRaw || doctorRaw.length < 2) continue;
    const doctorNormalized = normalizeDoctorName(doctorRaw);
    if (!doctorNormalized) continue;

    const shiftItems = row.items.filter((it) => it.x >= firstDayX - avgColGap * 0.55);
    for (const item of shiftItems) {
      const token = item.str.trim();
      if (!token || token === '-' || token === '–') continue;
      if (!ICU_SHIFT_CODES.has(token.toLowerCase())) continue;

      const centerX = item.x + (item.width ?? 10) / 2;
      const day = findNearestColumn(centerX, dayColumns, maxDist);
      if (!day) continue;

      const date = `${year}-${mm}-${String(day).padStart(2, '0')}`;
      const code = inVisiteSection && token.toUpperCase() === 'H' ? 'H' : token;
      const key = `${date}|${doctorNormalized.toLowerCase()}|${code.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      entries.push({
        date,
        doctorRaw,
        doctorNormalized,
        code,
        subArea: inVisiteSection ? 'Intensiv-Visite' : undefined,
      });
    }
  }

  return entries;
}

/**
 * Parses Kardiologie DIENSTPLAN MED I positioned PDF items (Hausdienst / Hintergrund / Visite)
 */
function parseKardDienstPositioned(
  items: PositionedTextItem[],
  year: number,
  month: number
): RawShiftEntry[] {
  const rows = groupItemsIntoRows(items, 5);

  let headerRow: { y: number; items: PositionedTextItem[] } | null = null;
  for (const row of rows) {
    const joined = row.items.map((i) => i.str.toLowerCase()).join(' ');
    if (joined.includes('hausdienst') && joined.includes('hintergrund')) {
      headerRow = row;
      break;
    }
  }

  const columns: Array<{ x: number; value: 'Hausdienst' | 'Hintergrund' | 'Visite' }> = [];
  if (headerRow) {
    for (const it of headerRow.items) {
      const l = it.str.trim().toLowerCase();
      const cx = it.x + (it.width ?? 40) / 2;
      if (l.includes('hausdienst')) columns.push({ x: cx, value: 'Hausdienst' });
      else if (l.includes('hintergrund')) columns.push({ x: cx, value: 'Hintergrund' });
      else if (l.includes('visite')) columns.push({ x: cx, value: 'Visite' });
    }
  }

  const mm = String(month).padStart(2, '0');
  const entries: RawShiftEntry[] = [];

  for (const row of rows) {
    if (headerRow && row.y >= headerRow.y - 2) continue;
    const dayItem = row.items.find((it) => /^(0?[1-9]|[12]\d|3[01])\.?$/.test(it.str.trim()));
    if (!dayItem) continue;
    const dayNum = Number(dayItem.str.trim().replace('.', ''));
    if (dayNum < 1 || dayNum > 31) continue;
    const date = `${year}-${mm}-${String(dayNum).padStart(2, '0')}`;

    const valueItems = row.items.filter(
      (it) =>
        it !== dayItem &&
        !/^(Mo|Di|Mi|Do|Fr|Sa|So)\.?$/i.test(it.str.trim())
    );

    if (columns.length >= 2) {
      // Group adjacent tokens belonging to the same column (e.g., "Vogel" + "(Krämer)")
      const colBuckets = new Map<'Hausdienst' | 'Hintergrund' | 'Visite', string[]>();
      for (const it of valueItems) {
        const cx = it.x + (it.width ?? 20) / 2;
        const col = findNearestColumn(cx, columns, 110);
        if (!col) continue;
        const arr = colBuckets.get(col) ?? [];
        arr.push(it.str.trim());
        colBuckets.set(col, arr);
      }

      for (const [colCode, tokens] of colBuckets.entries()) {
        const cellText = tokens.join(' ').trim();
        for (const doc of extractDoctorsFromCell(cellText)) {
          entries.push({
            date,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code: colCode,
            subArea: doc.subNote,
          });
        }
      }
    }
  }

  return entries;
}

/**
 * Parses Kardiologie Stationsbesetzung MED I positioned PDF items (KW columns)
 */
function parseKardStationPositioned(
  items: PositionedTextItem[],
  year: number,
  month: number
): RawShiftEntry[] {
  const rows = groupItemsIntoRows(items, 5);

  // Locate KW header row (e.g. "27 28 29 30" or "37 38 39 40")
  let kwRow: { y: number; items: PositionedTextItem[] } | null = null;
  for (const row of rows) {
    const nums = row.items.filter((it) => /^([1-4]\d|5[0-3]|0?[1-9])$/.test(it.str.trim()));
    const hasKwLabel = row.items.some((it) => /kalenderwoche/i.test(it.str));
    if (nums.length >= 3 && (hasKwLabel || nums.length <= 6)) {
      kwRow = row;
      break;
    }
  }
  if (!kwRow) return [];

  const kwNums = kwRow.items
    .filter((it) => /^\d{1,2}$/.test(it.str.trim()))
    .map((it) => ({
      kw: Number(it.str.trim()),
      x: it.x + (it.width ?? 20) / 2,
    }));

  // Find the date row right beneath the KW row (e.g. "06.07.26" or "07.09. – 11.09.")
  const dateRow = rows.find(
    (r) =>
      r.y < kwRow!.y - 2 &&
      r.y > kwRow!.y - 35 &&
      r.items.some((it) => /\d{2}\.\d{2}\./.test(it.str))
  );

  const weekColumns: Array<{ x: number; value: { kw: number; mondayIso: string } }> = [];
  for (const k of kwNums) {
    let mondayIso: string | null = null;
    if (dateRow) {
      // Combine nearby tokens in dateRow around k.x
      const nearby = dateRow.items
        .filter((it) => Math.abs(it.x + (it.width ?? 20) / 2 - k.x) < 55)
        .map((it) => it.str.trim())
        .join(' ');
      const m = nearby.match(/(\d{2})\.(\d{2})\.(?:(\d{2,4}))?/);
      if (m) {
        const dd = m[1];
        const mm = m[2];
        const startMonthNum = Number(mm);
        let yy: number;
        if (m[3]) {
          yy = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        } else {
          // Handle year boundary weeks (e.g. "28.12." inside a January plan -> year - 1,
          // or "01.01." inside a December plan -> year + 1)
          yy = year;
          if (month === 1 && startMonthNum === 12) yy = year - 1;
          else if (month === 12 && startMonthNum === 1) yy = year + 1;
        }
        mondayIso = `${yy}-${mm}-${dd}`;
      }
    }
    if (!mondayIso) {
      // Fallback: calculate ISO Monday for (year, kw)
      const jan4 = new Date(Date.UTC(year, 0, 4));
      const jan4Dow = (jan4.getUTCDay() + 6) % 7;
      const week1Mon = new Date(Date.UTC(year, 0, 4 - jan4Dow));
      const targetMon = new Date(week1Mon.getTime() + (k.kw - 1) * 7 * 86400000);
      mondayIso = targetMon.toISOString().slice(0, 10);
    }
    weekColumns.push({ x: k.x, value: { kw: k.kw, mondayIso } });
  }

  if (weekColumns.length === 0) return [];
  const firstWeekX = weekColumns[0].x;
  const colGap =
    weekColumns.length > 1
      ? (weekColumns[weekColumns.length - 1].x - weekColumns[0].x) /
        (weekColumns.length - 1)
      : 90;

  // Map row Y positions to major section labels ("Station 7-1", "CPU", "HKL", etc.)
  const sectionAnchors: Array<{ y: number; area: string }> = [];
  const areaMatchers: Array<[RegExp, string]> = [
    [/station\s*7\s*[-–]\s*1/i, 'Station 7-1'],
    [/station\s*5\s*[-–]\s*1/i, 'Station 5-1'],
    [/^hkl$/i, 'HKL'],
    [/^cpu$/i, 'CPU'],
    [/tagesklinik/i, 'Tagesklinik/UKG'],
    [/echokardiographie/i, 'Echokardiographie'],
    [/oberärzte/i, 'Oberärzte'],
    [/^epu$/i, 'EPU'],
    [/dienstärzte/i, 'Dienstärzte'],
    [/urlaub|zeitausgleich/i, 'Urlaub/ZA'],
  ];

  const headerBottomY = dateRow ? dateRow.y - 3 : kwRow.y - 10;

  for (const row of rows) {
    if (row.y >= headerBottomY) continue;
    const leftText = row.items
      .filter((it) => it.x < firstWeekX - colGap * 0.45)
      .map((it) => it.str.trim())
      .join(' ');
    for (const [regex, canonical] of areaMatchers) {
      if (regex.test(leftText)) {
        sectionAnchors.push({ y: row.y, area: canonical });
        break;
      }
    }
  }

  const anchorY = (areaName: string): number | null => {
    const found = sectionAnchors.find((a) => a.area === areaName);
    return found ? found.y : null;
  };

  // Helper to resolve exact target dates within a Mon-Fri week when a cell contains
  // a partial-week note like "(07.12.)", "(13.01.)", "(25./26.)", "(04./05.)", "(bis 06.01.)", "(ab 06.01.)", "(Mi.)"
  const resolveWeekTargetDates = (
    mondayIso: string,
    cellText: string
  ): string[] => {
    const weekDates = [0, 1, 2, 3, 4].map((offset) =>
      addDaysToIsoDate(mondayIso, offset)
    );
    const paren = cellText.match(/\(([^)]+)\)/);
    if (!paren) return weekDates;
    const note = paren[1].trim();

    // 1. Single weekday abbreviation like "(Mi.)", "(Mo.)", "(Fr.)"
    const wdOnly = note.match(/^(Mo|Di|Mi|Do|Fr)\.?$/i);
    if (wdOnly) {
      const map: Record<string, number> = { mo: 0, di: 1, mi: 2, do: 3, fr: 4 };
      const idx = map[wdOnly[1].toLowerCase()];
      return idx !== undefined ? [weekDates[idx]] : weekDates;
    }

    // 2. "bis dd.mm." -> from Monday up to and including dd.mm.
    const bisMatch = note.match(/^bis\s+(\d{1,2})\.(\d{1,2})\.?$/i);
    if (bisMatch) {
      const targetSuffix = `-${bisMatch[2].padStart(2, '0')}-${bisMatch[1].padStart(2, '0')}`;
      const matched = weekDates.filter((d) => d.slice(4) <= targetSuffix);
      if (matched.length > 0) return matched;
    }

    // 3. "ab dd.mm." -> from dd.mm. through Friday
    const abMatch = note.match(/^ab\s+(\d{1,2})\.(\d{1,2})\.?$/i);
    if (abMatch) {
      const targetSuffix = `-${abMatch[2].padStart(2, '0')}-${abMatch[1].padStart(2, '0')}`;
      const matched = weekDates.filter((d) => d.slice(4) >= targetSuffix);
      if (matched.length > 0) return matched;
    }

    // 4. Single exact date "(07.12.)" or "(13.01.)"
    const singleDate = note.match(/^(\d{1,2})\.(\d{1,2})\.?$/);
    if (singleDate) {
      const dd = singleDate[1].padStart(2, '0');
      const mm = singleDate[2].padStart(2, '0');
      const exactInWeek = weekDates.find((d) => d.endsWith(`-${mm}-${dd}`));
      if (exactInWeek) return [exactInWeek];
      // Even if outside Mon-Fri, construct exact date using the week's year
      const weekYear = Number(mondayIso.slice(0, 4));
      return [`${weekYear}-${mm}-${dd}`];
    }

    // 5. Slash-separated day list like "(25./26.)" or "(04./05.)" or "(07./08.)"
    if (/^\d{1,2}\.?\s*(?:\/\s*\d{1,2}\.?)+$/.test(note)) {
      const days = Array.from(note.matchAll(/\d{1,2}/g)).map((m) =>
        m[0].padStart(2, '0')
      );
      const matched = weekDates.filter((d) => days.includes(d.slice(8, 10)));
      if (matched.length > 0) return matched;
    }

    // 6. Explicit day range like "(22.-24.)"
    const rangeMatch = note.match(/^(\d{1,2})\.\s*[-–]\s*(\d{1,2})\.?$/);
    if (rangeMatch) {
      const startDay = Number(rangeMatch[1]);
      const endDay = Number(rangeMatch[2]);
      const matched = weekDates.filter((d) => {
        const dayNum = Number(d.slice(8, 10));
        return dayNum >= startDay && dayNum <= endDay;
      });
      if (matched.length > 0) return matched;
    }

    return weekDates;
  };

  // Pre-compute known Y boundaries for multi-row merged blocks (Oberärzte, Urlaub/ZA, etc.)
  const hklY = anchorY('HKL');
  const cpuY = anchorY('CPU');
  const tkY = anchorY('Tagesklinik/UKG');
  const echoY = anchorY('Echokardiographie');
  const oaY = anchorY('Oberärzte');
  const epuY = anchorY('EPU');
  const dienstY = anchorY('Dienstärzte');
  const urlaubY = anchorY('Urlaub/ZA');

  const entries: RawShiftEntry[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (row.y >= headerBottomY) continue;

    // Extract optional Zimmer sub-area on the left side
    const leftItems = row.items.filter((it) => it.x < firstWeekX - colGap * 0.45);
    const leftCombined = leftItems.map((i) => i.str.trim()).join(' ');
    const zimmerMatch = leftCombined.match(/Zimmer\s*\d+\s*[-–]\s*\d+/i);
    const subZimmer = zimmerMatch ? zimmerMatch[0].replace(/\s+/g, ' ') : undefined;

    // Determine exact section using Zimmer labels + vertical block boundaries (prevents tall merged blocks
    // like Oberärzte and Urlaub/ZA from bleeding into Echokardiographie or Dienstärzte)
    let area = 'Station 7-1';
    if (subZimmer && /Zimmer\s*(1\s*[-–]\s*4|5\s*[-–]\s*8|13\s*[-–]\s*18)/i.test(subZimmer)) {
      area = 'Station 7-1';
    } else if (subZimmer && /Zimmer\s*(8\s*[-–]\s*10|11\s*[-–]\s*14)/i.test(subZimmer)) {
      area = 'Station 5-1';
    } else if (hklY !== null && Math.abs(row.y - hklY) <= 10) {
      area = 'HKL';
    } else if (cpuY !== null && Math.abs(row.y - cpuY) <= 10) {
      area = 'CPU';
    } else if (tkY !== null && Math.abs(row.y - tkY) <= 18) {
      area = 'Tagesklinik/UKG';
    } else if (echoY !== null && Math.abs(row.y - echoY) <= 18) {
      area = 'Echokardiographie';
    } else if (epuY !== null && Math.abs(row.y - epuY) <= 16) {
      area = 'EPU';
    } else if (dienstY !== null && Math.abs(row.y - dienstY) <= 16) {
      area = 'Dienstärzte';
    } else if (
      oaY !== null &&
      (echoY === null || row.y < echoY - 18) &&
      (epuY === null || row.y > epuY + 16)
    ) {
      area = 'Oberärzte';
    } else if (
      urlaubY !== null &&
      (dienstY === null ? row.y <= urlaubY + 60 : row.y < dienstY - 16)
    ) {
      area = 'Urlaub/ZA';
    } else if (sectionAnchors.length > 0) {
      let best = sectionAnchors[0];
      let bestDist = Math.abs(row.y - best.y);
      for (const anchor of sectionAnchors) {
        const d = Math.abs(row.y - anchor.y);
        if (d < bestDist) {
          best = anchor;
          bestDist = d;
        }
      }
      area = best.area;
    }

    // Group right-side items into week columns
    const weekBuckets = new Map<number, string[]>();
    const rightItems = row.items.filter(
      (it) => it.x >= firstWeekX - colGap * 0.45
    );
    for (const it of rightItems) {
      const cx = it.x + (it.width ?? 20) / 2;
      const col = findNearestColumn(cx, weekColumns, colGap * 0.65);
      if (!col) continue;
      const arr = weekBuckets.get(col.kw) ?? [];
      arr.push(it.str.trim());
      weekBuckets.set(col.kw, arr);
    }

    for (const [kw, tokens] of weekBuckets.entries()) {
      const weekInfo = weekColumns.find((c) => c.value.kw === kw)?.value;
      if (!weekInfo) continue;
      const cellText = tokens.join(' ').trim();
      if (!cellText || cellText === '-') continue;

      const doctors = extractDoctorsFromCell(cellText);
      const targetDates = resolveWeekTargetDates(weekInfo.mondayIso, cellText);

      for (const doc of doctors) {
        const subParts = [subZimmer, doc.subNote, `KW ${kw}`].filter(Boolean);
        const subArea = subParts.join(' · ');

        for (const date of targetDates) {
          const key = `${date}|${doc.name.toLowerCase()}|${area.toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);

          entries.push({
            date,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code: area,
            subArea,
          });
        }
      }
    }
  }

  return entries;
}

/**
 * Pure parser for positioned PDF text items (used both in browser and Node unit tests).
 */
export function parsePositionedPdfItems(
  items: PositionedTextItem[],
  fileName: string,
  hintDepartment?: DepartmentType
): ParsedSchedulePreview {
  const fullText = items.map((i) => i.str).join(' ');
  const department = detectDepartmentFromText(fullText, hintDepartment);
  const { year, month } = detectMonthAndYear(fullText, fileName);

  let entries: RawShiftEntry[] = [];
  if (department === 'intensiv') {
    entries = parseIntensivPositioned(items, year, month);
  } else if (department === 'kardiologie_dienst') {
    entries = parseKardDienstPositioned(items, year, month);
  } else {
    entries = parseKardStationPositioned(items, year, month);
  }

  const doctors = Array.from(
    new Set(entries.map((e) => e.doctorNormalized))
  ).sort((a, b) => a.localeCompare(b, 'de'));

  const warnings: string[] = [];
  if (entries.length === 0) {
    warnings.push(
      'Es konnten automatisch keine Einträge im lokalen PDF-Text gefunden werden (z. B. reiner Bild-Scan). Bitte ggf. als Bild/Screenshot hochladen.'
    );
  }

  return {
    department,
    departmentLabel: DEPARTMENT_LABELS[department],
    year,
    month,
    monthLabel: `${MONTH_NAMES_DE[month - 1] ?? `Monat ${month}`} ${year}`,
    fileName,
    sourceFormat: 'pdf',
    doctors,
    entries,
    warnings,
  };
}

/**
 * Pure parser for plain text (from Word .docx or Tesseract.js JPG/PNG OCR).
 */
export function parsePlainScheduleText(
  text: string,
  fileName: string,
  sourceFormat: SchedulePlan['sourceFormat'],
  hintDepartment?: DepartmentType
): ParsedSchedulePreview {
  const department = detectDepartmentFromText(text, hintDepartment);
  const { year, month } = detectMonthAndYear(text, fileName);
  const mm = String(month).padStart(2, '0');
  const entries: RawShiftEntry[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  if (department === 'kardiologie_dienst') {
    // Match lines like "05. Fr. Beispiel Vogel (Krämer)" or "13. Sa. Mustermann Richter Bauer"
    for (const line of lines) {
      const m = line.match(
        /^(0?[1-9]|[12]\d|3[01])\.?\s+(?:Mo|Di|Mi|Do|Fr|Sa|So)\.?\s+(.+)$/i
      );
      if (!m) continue;
      const day = Number(m[1]);
      const date = `${year}-${mm}-${String(day).padStart(2, '0')}`;
      const rest = m[2].trim();
      // Tokenize respecting parentheticals like "Vogel (Krämer)"
      const tokens = rest.match(/[^\s(]+(?:\s*\([^)]+\))?/g) ?? [];
      const colNames: Array<'Hausdienst' | 'Hintergrund' | 'Visite'> = [
        'Hausdienst',
        'Hintergrund',
        'Visite',
      ];
      tokens.slice(0, 3).forEach((tok, idx) => {
        for (const doc of extractDoctorsFromCell(tok)) {
          entries.push({
            date,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code: colNames[idx],
            subArea: doc.subNote,
          });
        }
      });
    }
  } else {
    // Generic line parser for OCR/Word tables with ISO dates or German dates (dd.mm.yyyy)
    for (const line of lines) {
      const isoMatch = line.match(/(\d{4}-\d{2}-\d{2})\s+([A-Za-zÄÖÜäöüß/-]+)\s+([A-Za-zÄÖÜäöüß0-9/-]+)/);
      if (isoMatch) {
        const [, date, docRaw, code] = isoMatch;
        for (const doc of extractDoctorsFromCell(docRaw)) {
          entries.push({
            date,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code,
          });
        }
        continue;
      }
      const deMatch = line.match(/(\d{2})\.(\d{2})\.(20\d{2})\s+([A-Za-zÄÖÜäöüß/-]+)\s+([A-Za-zÄÖÜäöüß0-9/-]+)/);
      if (deMatch) {
        const [, dd, mo, yy, docRaw, code] = deMatch;
        for (const doc of extractDoctorsFromCell(docRaw)) {
          entries.push({
            date: `${yy}-${mo}-${dd}`,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code,
          });
        }
      }
    }
  }

  const doctors = Array.from(
    new Set(entries.map((e) => e.doctorNormalized))
  ).sort((a, b) => a.localeCompare(b, 'de'));

  const warnings: string[] = [];
  if (entries.length === 0) {
    warnings.push(
      'Im Browser-Offline-Modus konnten aus dieser Bild-/Textstruktur keine eindeutigen Tabellenzeilen gelesen werden. Tipp: Original-PDF oder Excel/CSV verwenden oder lokal mit KI-Backend starten.'
    );
  }

  return {
    department,
    departmentLabel: DEPARTMENT_LABELS[department],
    year,
    month,
    monthLabel: `${MONTH_NAMES_DE[month - 1] ?? `Monat ${month}`} ${year}`,
    fileName,
    sourceFormat,
    doctors,
    entries,
    warnings,
  };
}

/**
 * Browser-side spreadsheet parser (.xlsx, .xls, .csv)
 */
export function parseSpreadsheetBufferInBrowser(
  buffer: ArrayBuffer,
  fileName: string,
  hintDepartment?: DepartmentType
): ParsedSchedulePreview {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
    defval: '',
  });

  const entries: RawShiftEntry[] = [];
  let detectedDept: DepartmentType = hintDepartment ?? 'intensiv';

  if (rows.length > 0) {
    const headers = Object.keys(rows[0]).map((h) => h.trim().toLowerCase());
    const hasStructured =
      headers.some((h) => h === 'datum' || h === 'date') &&
      headers.some((h) => h === 'arzt' || h === 'doctor' || h === 'name') &&
      headers.some((h) => h === 'dienst' || h === 'code' || h === 'schicht');

    if (hasStructured) {
      for (const row of rows) {
        const map = new Map<string, string>();
        for (const [k, v] of Object.entries(row)) {
          map.set(k.trim().toLowerCase(), String(v ?? '').trim());
        }
        const dateStr = map.get('datum') || map.get('date') || '';
        const docRaw = map.get('arzt') || map.get('doctor') || map.get('name') || '';
        const code = map.get('dienst') || map.get('code') || map.get('schicht') || '';
        const subArea = map.get('bereich') || map.get('subarea') || undefined;
        const deptRaw = map.get('abteilung') || map.get('department') || '';
        if (deptRaw && !hintDepartment) {
          detectedDept = detectDepartmentFromText(deptRaw);
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !docRaw || !code) continue;
        for (const doc of extractDoctorsFromCell(docRaw)) {
          entries.push({
            date: dateStr,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code,
            subArea: [subArea, doc.subNote].filter(Boolean).join(' · ') || undefined,
          });
        }
      }
    }
  }

  if (entries.length > 0) {
    const year = Number(entries[0].date.slice(0, 4));
    const month = Number(entries[0].date.slice(5, 7));
    return {
      department: detectedDept,
      departmentLabel: DEPARTMENT_LABELS[detectedDept],
      year,
      month,
      monthLabel: `${MONTH_NAMES_DE[month - 1] ?? `Monat ${month}`} ${year}`,
      fileName,
      sourceFormat: fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx',
      doctors: Array.from(new Set(entries.map((e) => e.doctorNormalized))).sort(
        (a, b) => a.localeCompare(b, 'de')
      ),
      entries,
      warnings: [],
    };
  }

  // Fallback: serialize sheet to plain text and parse via plain schedule text parser
  const text = XLSX.utils.sheet_to_csv(firstSheet, { FS: ' ' });
  return parsePlainScheduleText(
    text,
    fileName,
    fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx',
    hintDepartment
  );
}

/**
 * Full client-side browser parser for GitHub Pages static deployment (ZERO server required!).
 * Supports PDF (pdfjs-dist), JPG/PNG/WEBP (tesseract.js OCR), DOCX (mammoth), XLSX/CSV (xlsx).
 */
export async function parseFileInBrowser(
  file: File | Blob,
  fileName: string,
  hintDepartment?: DepartmentType
): Promise<ParsedSchedulePreview> {
  const lower = fileName.toLowerCase();
  const mime = file.type || '';

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    const ab = await file.arrayBuffer();
    return parseSpreadsheetBufferInBrowser(ab, fileName, hintDepartment);
  }

  if (lower.endsWith('.docx')) {
    const mammothMod = await import('mammoth');
    const ab = await file.arrayBuffer();
    const res = await mammothMod.extractRawText({ arrayBuffer: ab });
    return parsePlainScheduleText(res.value, fileName, 'docx', hintDepartment);
  }

  if (lower.endsWith('.pdf') || mime === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist');
    const workerUrl = (
      await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    ).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

    const ab = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(ab) }).promise;
    const allItems: PositionedTextItem[] = [];

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const yOffset = (pageNum - 1) * (viewport.height + 50);

      for (const item of textContent.items) {
        if ('str' in item && item.str.trim()) {
          allItems.push({
            str: item.str,
            x: item.transform[4],
            y: item.transform[5] - yOffset,
            width: item.width,
          });
        }
      }
    }

    return parsePositionedPdfItems(allItems, fileName, hintDepartment);
  }

  // Image files (JPG / PNG / WEBP) -> run German OCR directly in browser via Tesseract.js
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|bmp)$/.test(lower)) {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('deu');
    try {
      const { data } = await worker.recognize(file);
      return parsePlainScheduleText(data.text, fileName, 'image', hintDepartment);
    } finally {
      await worker.terminate();
    }
  }

  throw new Error(
    `Dateiformat "${fileName}" wird nicht unterstützt. Bitte PDF, JPG/PNG, DOCX, XLSX oder CSV wählen.`
  );
}
