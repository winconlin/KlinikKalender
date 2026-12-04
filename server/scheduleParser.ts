import { GoogleGenAI, Type } from '@google/genai';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {
  DepartmentType,
  ParsedSchedulePreview,
  RawShiftEntry,
  SchedulePlan,
} from '../src/types/schedule';
import {
  DEPARTMENT_LABELS,
  MONTH_NAMES_DE,
} from '../src/data/defaultShiftRules';
import {
  addDaysToIsoDate,
  extractDoctorsFromCell,
  normalizeDoctorName,
} from '../src/utils/shiftEngine';

const MODEL_NAME = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY ist auf dem Server nicht konfiguriert. Bitte prüfen Sie die Umgebungsvariablen.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SCHEDULE_EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    department: {
      type: Type.STRING,
      description:
        'Exactly one of: "intensiv" (Intensivstation / ITS), "kardiologie_dienst" (DIENSTPLAN MED I mit Spalten Hausdienst/Hintergrund/Visite), "kardiologie_station" (Stationsbesetzung MED I nach Kalenderwochen).',
    },
    year: {
      type: Type.INTEGER,
      description: '4-digit year, e.g. 2025 or 2026.',
    },
    month: {
      type: Type.INTEGER,
      description: 'Month number 1 to 12.',
    },
    planDateLabel: {
      type: Type.STRING,
      description: 'Optional document date/version stamp found in header, e.g. "Stand 16.10.2025".',
    },
    entries: {
      type: Type.ARRAY,
      description:
        'Every shift or station assignment found in the schedule. For weekly Stationsbesetzung tables, expand each Kalenderwoche column into the 5 weekday dates (Monday to Friday, YYYY-MM-DD). Omit empty cells, "-" dashes, and blacked-out cells.',
      items: {
        type: Type.OBJECT,
        properties: {
          date: {
            type: Type.STRING,
            description: 'Start date in YYYY-MM-DD format.',
          },
          doctorRaw: {
            type: Type.STRING,
            description:
              'Doctor name exactly as written in the cell/row (e.g., "Mustermann", "Lindner 80%", "Mustermann/Bergmann", "Vogel (Krämer)").',
          },
          code: {
            type: Type.STRING,
            description:
              'Shift code or area name. For intensiv: Fost, Fwest, Fs, Sost, Swest, Nost, Nwest, OT, OTS, Otc, V, H, NA, ADM, FB, CPR, U, WF, EZ. For kardiologie_dienst: Hausdienst, Hintergrund, Visite. For kardiologie_station: Station 7-1, Station 5-1, CPU, HKL, Tagesklinik/UKG, Echokardiographie, EPU, Oberärzte, Dienstärzte, Urlaub/ZA.',
          },
          subArea: {
            type: Type.STRING,
            description:
              'Optional room range, KW number, or note (e.g. "Zimmer 8-10 · KW 38").',
          },
        },
        required: ['date', 'doctorRaw', 'code'],
      },
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Any ambiguities, partially cropped cells, or notes for the doctor to double-check.',
    },
  },
  required: ['department', 'year', 'month', 'entries'],
};

const EXTRACTION_SYSTEM_PROMPT = `Du bist ein hochpräziser Extraktions-Assistent für deutsche Krankenhaus-Dienstpläne (insbesondere Internistische Intensivstation und Kardiologie / MED I).

Analysiere das hochgeladene Dokument (PDF, Foto/JPG/PNG, Word-Text oder Excel-Tabelle) sorgfältig und extrahiere ALLE Diensteinträge als strukturiertes JSON.

Regeln für die 3 bekannten Plan-Typen:
1. "intensiv" (Dienstplan Internistische Intensivstation):
   - Spalten sind die Tage 01 bis 28/30/31 des Monats.
   - Zeilen enthalten 3 Bereiche: "Oberärzte", "Assistenten" und unten "Intensiv-Visite" (mit rotem "H").
   - Extrahiere jede nicht-leere Zelle mit einem Dienstkürzel (z. B. Fost, Fwest, Fs, Sost, Swest, Nost, Nwest, OT, OTS, Otc, V, H, NA, ADM, FB, ZA, CPR, U, WF, EZ, B, K).
   - Ignoriere leere Zellen, Striche ("-") und schwarz ausgefüllte Blöcke.
   - Achte extrem genau auf die Spaltenzuordnung (Datum 01..31) und Zeilenzuordnung (Arztname).

2. "kardiologie_dienst" (DIENSTPLAN MED I):
   - Zeilen sind Tage 01 bis 30/31.
   - Spalten sind "Hausdienst", "Hintergrund" und "Visite".
   - Erstelle für jede belegte Spalte einen Eintrag mit code="Hausdienst", code="Hintergrund" bzw. code="Visite".
   - Prüfe IMMER das Jahr anhand der Wochentage (z. B. "01. Di." im Dezember -> 2026, auch wenn in der Überschrift versehentlich ein Tippfehler beim Jahr steht).

3. "kardiologie_station" (Stationsbesetzung MED I):
   - Spalten sind Kalenderwochen (z. B. KW 1 "04.01. – 08.01." -> Montag 04.01. ist 2027).
   - Expandiere jede Wochenzuordnung auf die 5 Werktage Montag bis Freitag (YYYY-MM-DD). Falls bei einem Namen spezifische Tage oder Wochentage in Klammern stehen (z. B. "Beispiel (07.12.)", "(25./26.)", "(bis 06.01.)", "(ab 06.01.)", "(Mi.)"), erzeuge nur Einträge für genau diese Tage.
   - Nutze als code den Bereichsnamen ("Station 7-1", "Station 5-1", "CPU", "HKL", "Tagesklinik/UKG", "Echokardiographie", "EPU", "Oberärzte", "Dienstärzte", "Urlaub/ZA") und trage Zimmernummern ("Zimmer 1-4", "Zimmer 5-8", "Zimmer 13-18", "Zimmer 8-10", "Zimmer 11-14") sowie KW in subArea ein.

Wichtige Qualitätsregeln:
- Gib Daten IMMER im Format YYYY-MM-DD aus.
- Erfinde niemals Einträge. Wenn ein Monat nur teilweise befüllt ist (z. B. 01.–06. im Januar 2026), gib nur die tatsächlich befüllten Tage zurück.
- Bei mehreren Namen in einer Zelle (z. B. "Mustermann/Bergmann" oder "Vogel (Krämer)") gib den Zellinhalt vollständig in doctorRaw zurück. Hinweise wie "(Notarzt)", "(ZNA)", "(Mi.)" oder Datumsangaben sind KEINE Arztnamen.`;

function detectSourceFormat(
  fileName: string,
  mimeType: string
): SchedulePlan['sourceFormat'] {
  const lower = fileName.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (
    mimeType.startsWith('image/') ||
    /\.(jpe?g|png|webp|heic|bmp)$/.test(lower)
  ) {
    return 'image';
  }
  if (
    lower.endsWith('.docx') ||
    mimeType.includes('wordprocessingml')
  ) {
    return 'docx';
  }
  if (lower.endsWith('.csv') || mimeType === 'text/csv') return 'csv';
  if (/\.(xlsx|xls)$/.test(lower) || mimeType.includes('spreadsheet')) {
    return 'xlsx';
  }
  return 'pdf';
}

function normalizeParsedDepartment(raw: string): DepartmentType {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('station')) return 'kardiologie_station';
  if (lower.includes('kard') || lower.includes('med')) return 'kardiologie_dienst';
  return 'intensiv';
}

/**
 * Fast local deterministic parser for standard CSV/XLSX tables containing
 * columns: Datum, Arzt, Dienst (optional: Abteilung, Bereich).
 * Falls back to Gemini when spreadsheet has a complex visual hospital layout.
 */
function tryParseStructuredSpreadsheetLocally(
  buffer: Buffer,
  fileName: string,
  sourceFormat: 'xlsx' | 'csv'
): ParsedSchedulePreview | null {
  try {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) return null;
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
    });
    if (rows.length === 0) return null;

    const headers = Object.keys(rows[0]).map((h) => h.trim().toLowerCase());
    const hasDate = headers.some((h) => h === 'datum' || h === 'date');
    const hasDoctor = headers.some(
      (h) => h === 'arzt' || h === 'doctor' || h === 'name'
    );
    const hasShift = headers.some(
      (h) => h === 'dienst' || h === 'code' || h === 'schicht'
    );

    if (!hasDate || !hasDoctor || !hasShift) {
      return null;
    }

    const entries: RawShiftEntry[] = [];
    let detectedDept: DepartmentType = 'intensiv';

    for (const row of rows) {
      const lookup = new Map<string, string>();
      for (const [k, v] of Object.entries(row)) {
        lookup.set(k.trim().toLowerCase(), String(v ?? '').trim());
      }
      const dateStr = lookup.get('datum') || lookup.get('date') || '';
      const doctorRaw =
        lookup.get('arzt') || lookup.get('doctor') || lookup.get('name') || '';
      const code =
        lookup.get('dienst') || lookup.get('code') || lookup.get('schicht') || '';
      const subArea = lookup.get('bereich') || lookup.get('subarea') || undefined;
      const deptVal = lookup.get('abteilung') || lookup.get('department') || '';
      if (deptVal) detectedDept = normalizeParsedDepartment(deptVal);

      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !doctorRaw || !code) continue;
      for (const doc of extractDoctorsFromCell(doctorRaw)) {
        entries.push({
          date: dateStr,
          doctorRaw: doc.raw,
          doctorNormalized: doc.name,
          code,
          subArea: [subArea, doc.subNote].filter(Boolean).join(' · ') || undefined,
        });
      }
    }

    if (entries.length === 0) return null;
    const firstDate = entries[0].date;
    const year = Number(firstDate.slice(0, 4));
    const month = Number(firstDate.slice(5, 7));
    const doctors = Array.from(
      new Set(entries.map((e) => e.doctorNormalized))
    ).sort((a, b) => a.localeCompare(b, 'de'));

    return {
      department: detectedDept,
      departmentLabel: DEPARTMENT_LABELS[detectedDept],
      year,
      month,
      monthLabel: `${MONTH_NAMES_DE[month - 1] ?? `Monat ${month}`} ${year}`,
      fileName,
      sourceFormat,
      doctors,
      entries,
      warnings: [],
    };
  } catch {
    return null;
  }
}

export async function parseUploadedSchedule(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  hintDepartment?: DepartmentType
): Promise<ParsedSchedulePreview> {
  const sourceFormat = detectSourceFormat(fileName, mimeType);

  // Fast deterministic path for clean structured CSV/Excel files
  if (sourceFormat === 'csv' || sourceFormat === 'xlsx') {
    const localParsed = tryParseStructuredSpreadsheetLocally(
      buffer,
      fileName,
      sourceFormat
    );
    if (localParsed) {
      if (hintDepartment) {
        localParsed.department = hintDepartment;
        localParsed.departmentLabel = DEPARTMENT_LABELS[hintDepartment];
      }
      return localParsed;
    }
  }

  const ai = getGeminiClient();
  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  const deptHintLine = hintDepartment
    ? `Hinweis der Nutzerin/des Nutzers: Erwartete Abteilung ist "${hintDepartment}".`
    : 'Erkenne die Abteilung automatisch aus Überschriften und Struktur.';

  if (sourceFormat === 'pdf' || sourceFormat === 'image') {
    const resolvedMime =
      sourceFormat === 'pdf'
        ? 'application/pdf'
        : mimeType && mimeType.startsWith('image/')
        ? mimeType
        : fileName.toLowerCase().endsWith('.png')
        ? 'image/png'
        : 'image/jpeg';

    parts.push({
      inlineData: {
        mimeType: resolvedMime,
        data: buffer.toString('base64'),
      },
    });
    parts.push({
      text: `Dateiname: "${fileName}"\n${deptHintLine}\nExtrahiere alle Diensteinträge dieses Plans präzise im vorgegebenen JSON-Schema.`,
    });
  } else if (sourceFormat === 'docx') {
    const extracted = await mammoth.extractRawText({ buffer });
    const htmlExtracted = await mammoth.convertToHtml({ buffer });
    const content =
      htmlExtracted.value.length > 20 ? htmlExtracted.value : extracted.value;
    if (!content.trim()) {
      throw new Error('Die Word-Datei (.docx) enthält keinen lesbaren Text.');
    }
    parts.push({
      text: `Dateiname: "${fileName}"\n${deptHintLine}\nHier ist der Inhalt der Word-Datei (HTML/Tabellenstruktur):\n\n${content}\n\nExtrahiere alle Diensteinträge präzise im vorgegebenen JSON-Schema.`,
    });
  } else {
    // Complex hospital Excel/CSV grid -> serialize sheets to TSV for Gemini
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheetTexts = workbook.SheetNames.map((name) => {
      const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[name], { FS: '\t' });
      return `--- Tabellenblatt: ${name} ---\n${csv}`;
    }).join('\n\n');

    if (!sheetTexts.trim()) {
      throw new Error('Die Excel-/CSV-Datei enthält keine lesbaren Zellen.');
    }
    parts.push({
      text: `Dateiname: "${fileName}"\n${deptHintLine}\nHier ist der Tabelleninhalt:\n\n${sheetTexts}\n\nExtrahiere alle Diensteinträge präzise im vorgegebenen JSON-Schema.`,
    });
  }

  let lastError: unknown;
  let responseText = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: { parts },
        config: {
          systemInstruction: EXTRACTION_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: SCHEDULE_EXTRACTION_SCHEMA,
        },
      });
      responseText = (response.text ?? '').trim();
      if (responseText) break;
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }

  if (!responseText) {
    const msg =
      lastError instanceof Error
        ? lastError.message
        : 'Unbekannter Fehler bei der KI-Analyse.';
    throw new Error(`Dienstplan konnte nicht ausgelesen werden: ${msg}`);
  }

  const parsed = JSON.parse(responseText) as {
    department: string;
    year: number;
    month: number;
    planDateLabel?: string;
    entries: Array<{
      date: string;
      doctorRaw: string;
      code: string;
      subArea?: string;
    }>;
    warnings?: string[];
  };

  const department = hintDepartment ?? normalizeParsedDepartment(parsed.department);
  const year = Number(parsed.year) || new Date().getFullYear();
  const month = Math.min(12, Math.max(1, Number(parsed.month) || 1));

  // Normalize doctors and split compound cells ("Mustermann/Bergmann", "Vogel (Krämer)")
  const normalizedEntries: RawShiftEntry[] = [];
  const seenKeys = new Set<string>();

  for (const raw of parsed.entries ?? []) {
    if (!raw.date || !raw.doctorRaw || !raw.code) continue;
    const cleanCode = raw.code.trim();
    if (!cleanCode || cleanCode === '-' || cleanCode === '–') continue;

    // Normalize valid YYYY-MM-DD
    const dateMatch = raw.date.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) continue;
    const validDate = addDaysToIsoDate(raw.date.trim(), 0);

    const doctors = extractDoctorsFromCell(raw.doctorRaw);
    for (const doc of doctors) {
      const subParts = [raw.subArea?.trim(), doc.subNote].filter(Boolean);
      const subArea = subParts.length > 0 ? subParts.join(' · ') : undefined;
      const dedupeKey = `${validDate}|${doc.name.toLowerCase()}|${cleanCode.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      normalizedEntries.push({
        date: validDate,
        doctorRaw: doc.raw,
        doctorNormalized: normalizeDoctorName(doc.name),
        code: cleanCode,
        subArea,
      });
    }
  }

  const doctors = Array.from(
    new Set(normalizedEntries.map((e) => e.doctorNormalized))
  ).sort((a, b) => a.localeCompare(b, 'de'));

  return {
    department,
    departmentLabel: DEPARTMENT_LABELS[department],
    year,
    month,
    monthLabel: `${MONTH_NAMES_DE[month - 1] ?? `Monat ${month}`} ${year}`,
    planDateLabel: parsed.planDateLabel || undefined,
    fileName,
    sourceFormat,
    doctors,
    entries: normalizedEntries,
    warnings: parsed.warnings ?? [],
  };
}
