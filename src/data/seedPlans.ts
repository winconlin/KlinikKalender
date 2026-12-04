import {
  AppStoreState,
  AttachedSampleFile,
  RawShiftEntry,
  SchedulePlan,
} from '../types/schedule';
import {
  DEFAULT_SETTINGS,
  DEPARTMENT_LABELS,
} from './defaultShiftRules';
import {
  addDaysToIsoDate,
  extractDoctorsFromCell,
  normalizeDoctorName,
} from '../utils/shiftEngine';

/**
 * Helper to expand an ICU doctor's compact day->code map into RawShiftEntry[]
 */
function buildIcuEntries(
  year: number,
  month: number,
  rows: Array<{ doctorRaw: string; shifts: Record<number, string> }>
): RawShiftEntry[] {
  const entries: RawShiftEntry[] = [];
  const mm = String(month).padStart(2, '0');
  for (const row of rows) {
    const doctorNormalized = normalizeDoctorName(row.doctorRaw);
    for (const [dayStr, code] of Object.entries(row.shifts)) {
      const dd = String(Number(dayStr)).padStart(2, '0');
      entries.push({
        date: `${year}-${mm}-${dd}`,
        doctorRaw: row.doctorRaw,
        doctorNormalized,
        code,
      });
    }
  }
  return entries;
}

/**
 * Helper to expand a MED I Dienstplan (day -> Hausdienst / Hintergrund / Visite)
 */
function buildKardDienstEntries(
  year: number,
  month: number,
  days: Array<[number, string, string, string?]>
): RawShiftEntry[] {
  const entries: RawShiftEntry[] = [];
  const mm = String(month).padStart(2, '0');
  for (const [day, haus, hinter, visite] of days) {
    const date = `${year}-${mm}-${String(day).padStart(2, '0')}`;
    const cols: Array<{ code: string; value?: string }> = [
      { code: 'Hausdienst', value: haus },
      { code: 'Hintergrund', value: hinter },
      { code: 'Visite', value: visite },
    ];
    for (const col of cols) {
      if (!col.value) continue;
      for (const parsed of extractDoctorsFromCell(col.value)) {
        entries.push({
          date,
          doctorRaw: parsed.raw,
          doctorNormalized: parsed.name,
          code: col.code,
          subArea: parsed.subNote,
        });
      }
    }
  }
  return entries;
}

/**
 * Helper to expand MED I Stationsbesetzung weekly columns (Monday dates -> Mon-Fri)
 */
function buildKardStationEntries(
  weeks: Array<{
    kw: number;
    mondayIso: string;
    assignments: Array<{ area: string; subArea?: string; cell: string }>;
  }>
): RawShiftEntry[] {
  const entries: RawShiftEntry[] = [];
  for (const week of weeks) {
    for (const item of week.assignments) {
      if (!item.cell.trim()) continue;
      const doctors = extractDoctorsFromCell(item.cell);
      for (const doc of doctors) {
        for (let offset = 0; offset < 5; offset++) {
          const date = addDaysToIsoDate(week.mondayIso, offset);
          const subParts = [item.subArea, doc.subNote, `KW ${week.kw}`].filter(
            Boolean
          );
          entries.push({
            date,
            doctorRaw: doc.raw,
            doctorNormalized: doc.name,
            code: item.area,
            subArea: subParts.join(' · '),
          });
        }
      }
    }
  }
  return entries;
}

// --- Fiktive, vollständig anonymisierte Demo-Dienstpläne (keine echten Klinikdaten) ---

const demoIcuEntries = buildIcuEntries(2026, 6, [
  {
    doctorRaw: 'Mustermann',
    shifts: {
      1: 'Fost', 2: 'Fost', 3: 'Nost', 4: 'Nost',
      8: 'Sost', 9: 'Sost', 10: 'Sost',
      15: 'U', 16: 'U', 17: 'U', 18: 'U', 19: 'U',
      24: 'Swest', 25: 'Swest', 26: 'Nwest', 27: 'Nwest',
    },
  },
  {
    doctorRaw: 'Beispiel',
    shifts: {
      1: 'Sost', 2: 'Sost', 5: 'Fost', 6: 'Fost',
      11: 'Nost', 12: 'Nost', 13: 'Nost',
      20: 'Fwest', 21: 'Fwest', 22: 'Swest',
    },
  },
  {
    doctorRaw: 'Bergmann',
    shifts: {
      1: 'Nost', 2: 'Nost', 6: 'Sost', 7: 'Sost',
      14: 'Fost', 15: 'Fost', 16: 'Fwest',
      22: 'Nwest', 23: 'Nwest', 28: 'Fost',
    },
  },
  {
    doctorRaw: 'Lindner 80%',
    shifts: {
      3: 'Fwest', 4: 'Fwest', 5: 'Swest',
      10: 'Fost', 11: 'Fost', 18: 'Nost', 19: 'Nost',
      25: 'Fwest', 26: 'Fwest',
    },
  },
]);

const demoKardDienstEntries = buildKardDienstEntries(2026, 7, [
  [1, 'Beispiel', 'Richter'],
  [2, 'Bergmann', 'Vogel'],
  [3, 'Beispiel', 'Krämer'],
  [4, 'Lindner', 'Krämer', 'Bauer'],
  [5, 'Mustermann', 'Krämer'],
  [6, 'Bauer', 'Richter'],
  [7, 'Mustermann', 'Vogel'],
  [8, 'Bauer', 'Krämer'],
  [9, 'Mustermann', 'Richter'],
  [10, 'Bauer', 'Vogel (Krämer)'],
  [11, 'Lindner', 'Vogel', 'Beispiel'],
  [12, 'Bergmann', 'Vogel'],
  [15, 'Beispiel', 'Richter'],
  [18, 'Bauer', 'Richter', 'Mustermann'],
  [21, 'Mustermann', 'Vogel'],
  [24, 'Bergmann', 'Krämer'],
  [25, 'Lindner', 'Krämer', 'Beispiel'],
  [28, 'Mustermann', 'Richter'],
]);

const demoKardStationEntries = buildKardStationEntries([
  {
    kw: 27,
    mondayIso: '2026-07-06',
    assignments: [
      { area: 'Station 7-1', subArea: 'Zimmer 1-4', cell: 'Beispiel' },
      { area: 'Station 5-1', subArea: 'Zimmer 8-10', cell: 'Bergmann' },
      { area: 'CPU', cell: 'Lindner' },
      { area: 'Tagesklinik/UKG', cell: 'Bauer' },
      { area: 'Dienstärzte', cell: 'Mustermann' },
    ],
  },
  {
    kw: 28,
    mondayIso: '2026-07-13',
    assignments: [
      { area: 'Station 7-1', subArea: 'Zimmer 1-4', cell: 'Lindner' },
      { area: 'Station 5-1', subArea: 'Zimmer 8-10', cell: 'Beispiel' },
      { area: 'CPU', cell: 'Bauer' },
      { area: 'Urlaub/ZA', cell: 'Mustermann' },
    ],
  },
  {
    kw: 29,
    mondayIso: '2026-07-20',
    assignments: [
      { area: 'Station 7-1', subArea: 'Zimmer 1-4', cell: 'Beispiel' },
      { area: 'CPU', cell: 'Mustermann/Bergmann' },
      { area: 'HKL', cell: 'Bauer' },
      { area: 'EPU', cell: 'Lindner' },
    ],
  },
  {
    kw: 30,
    mondayIso: '2026-07-27',
    assignments: [
      { area: 'Station 5-1', subArea: 'Zimmer 8-10', cell: 'Mustermann' },
      { area: 'Station 7-1', subArea: 'Zimmer 1-4', cell: 'Bergmann' },
      { area: 'CPU', cell: 'Beispiel' },
      { area: 'Tagesklinik/UKG', cell: 'Lindner' },
    ],
  },
]);

function uniqueDoctors(entries: RawShiftEntry[]): string[] {
  return Array.from(new Set(entries.map((e) => e.doctorNormalized))).sort(
    (a, b) => a.localeCompare(b, 'de')
  );
}

export function createSeedPlans(): SchedulePlan[] {
  return [
    {
      id: 'demo-intensiv-2026-06',
      department: 'intensiv',
      departmentLabel: DEPARTMENT_LABELS.intensiv,
      year: 2026,
      month: 6,
      monthLabel: 'Juni 2026',
      version: 1,
      planDateLabel: 'Demo-Beispielplan',
      fileName: 'Demo_Intensivstation_2026-06.pdf',
      importedAt: '2026-06-01T08:00:00.000Z',
      sourceFormat: 'seed',
      doctors: uniqueDoctors(demoIcuEntries),
      entries: demoIcuEntries,
    },
    {
      id: 'demo-kard-dienst-2026-07',
      department: 'kardiologie_dienst',
      departmentLabel: DEPARTMENT_LABELS.kardiologie_dienst,
      year: 2026,
      month: 7,
      monthLabel: 'Juli 2026',
      version: 1,
      planDateLabel: 'Demo-Beispielplan',
      fileName: 'Demo_MED1_Dienstplan_2026-07.pdf',
      importedAt: '2026-06-15T09:00:00.000Z',
      sourceFormat: 'seed',
      doctors: uniqueDoctors(demoKardDienstEntries),
      entries: demoKardDienstEntries,
    },
    {
      id: 'demo-kard-station-2026-07',
      department: 'kardiologie_station',
      departmentLabel: DEPARTMENT_LABELS.kardiologie_station,
      year: 2026,
      month: 7,
      monthLabel: 'Juli 2026',
      version: 1,
      planDateLabel: 'Demo-Beispielplan',
      fileName: 'Demo_MED1_Stationsbesetzung_2026-07.pdf',
      importedAt: '2026-06-15T09:05:00.000Z',
      sourceFormat: 'seed',
      doctors: uniqueDoctors(demoKardStationEntries),
      entries: demoKardStationEntries,
    },
  ];
}

export function createInitialStoreState(): AppStoreState {
  return {
    selectedDoctor: 'Mustermann',
    plans: createSeedPlans(),
    changes: [],
    uidSequences: {},
    cancelledEvents: {},
    settings: DEFAULT_SETTINGS,
  };
}

/**
 * Keine echten Klinik-PDFs im Repository hinterlegt (Datenschutz).
 * Alle Dienstpläne werden lokal vom eigenen Gerät im Browser eingelesen.
 */
export const ATTACHED_SAMPLE_FILES: AttachedSampleFile[] = [];
