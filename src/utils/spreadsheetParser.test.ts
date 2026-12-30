import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createSeedPlans } from '../data/seedPlans';
import { DepartmentType, RawShiftEntry } from '../types/schedule';
import { parseSpreadsheet, parseSpreadsheetList } from './spreadsheetParser';

type Value = string | number | XLSX.CellObject | null;

/** A real Excel date. Format 14 is what German Excel stores for TT.MM.JJJJ. */
function excelDate(iso: string, format = 'm/d/yy'): XLSX.CellObject {
  return { t: 'n', v: Date.parse(iso) / 86400000 + 25569, z: format };
}

function excelFile(
  sheets: Record<string, Value[][]>,
  merges: string[] = [],
  bookType: 'xlsx' | 'biff8' = 'xlsx',
): Uint8Array {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!merges'] = merges.map((range) => XLSX.utils.decode_range(range));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  return new Uint8Array(XLSX.write(workbook, { type: 'array', bookType }));
}

function seedEntries(department: DepartmentType): RawShiftEntry[] {
  return createSeedPlans().find((p) => p.department === department)!.entries;
}

function summary(entries: RawShiftEntry[]): string[] {
  return entries.map((e) => `${e.date} ${e.doctorNormalized} ${e.code}`).sort();
}

const LIST_HEADER = ['Datum', 'Arzt', 'Dienst', 'Abteilung'];

test('reads every shift of a list with Excel dates', () => {
  const seed = seedEntries('kardiologie_dienst');
  const rows = [
    ['Dienstliste'],
    [],
    LIST_HEADER,
    ...seed.map((e) => [
      excelDate(e.date),
      e.doctorNormalized,
      e.code,
      'Kardiologie Dienstplan',
    ]),
  ];
  for (const [bookType, name] of [
    ['xlsx', 'Liste.xlsx'],
    ['biff8', 'Liste.xls'],
  ] as const) {
    const preview = parseSpreadsheet(
      excelFile({ Tabelle1: rows }, [], bookType),
      name,
    );
    assert.equal(preview.department, 'kardiologie_dienst');
    assert.equal(preview.monthLabel, 'Juli 2026');
    assert.deepEqual(summary(preview.entries), summary(seed));
    assert.deepEqual(preview.warnings, []);
  }
});

test('reads CSV files in the formats Excel saves, without swapping day and month', () => {
  const lines = (date: string, separator: string) =>
    [
      LIST_HEADER.join(separator),
      [date, 'Krämer', 'Fost', 'Intensivstation'].join(separator),
    ].join('\r\n');
  const windows1252 = Uint8Array.from(lines('05.07.2026', ';'), (c) =>
    c.charCodeAt(0),
  );
  const files = [
    windows1252,
    ...[
      lines('05.07.2026', ';'),
      `\ufeff${lines('5.7.26', ',')}`,
      lines('2026-07-05', ';'),
      lines('So, 05.07.2026', ';'),
    ].map((text) => new TextEncoder().encode(text)),
  ];
  for (const file of files) {
    const preview = parseSpreadsheetList(file, 'Liste.csv');
    assert.equal(preview?.department, 'intensiv');
    assert.deepEqual(summary(preview.entries), ['2026-07-05 Krämer Fost']);
  }
});

test('names what it leaves out of a list', () => {
  const unreadable = parseSpreadsheet(
    excelFile({
      A: [
        LIST_HEADER,
        ['05.07.2026', 'Vogel', 'Visite', ''],
        ['31.06.2026', 'Vogel', 'Visite', ''],
        ['', '', '', ''],
      ],
    }),
    'Liste.xlsx',
  );
  assert.equal(unreadable.department, 'kardiologie_dienst');
  assert.equal(unreadable.entries.length, 1);
  assert.match(unreadable.warnings![0], /^1 Zeile wurde übersprungen/);

  const mixed = excelFile({
    A: [
      LIST_HEADER,
      ['05.07.2026', 'Vogel', 'Visite', 'MED I Dienst'],
      ['06.07.2026', 'Vogel', 'Visite', 'MED I Dienst'],
      ['07.07.2026', 'Vogel', 'Fost', 'ITS'],
    ],
  });
  const main = parseSpreadsheet(mixed, 'Liste.xlsx');
  assert.equal(main.department, 'kardiologie_dienst');
  assert.equal(main.entries.length, 2);
  assert.match(main.warnings![0], /mehrere Abteilungen/);
  const chosen = parseSpreadsheet(mixed, 'Liste.xlsx', 'intensiv');
  assert.deepEqual(summary(chosen.entries), ['2026-07-07 Vogel Fost']);

  const sheet = [LIST_HEADER, ['05.07.2026', 'Vogel', 'Visite', '']];
  const sheets = parseSpreadsheet(
    excelFile({ Juli: sheet, August: sheet }),
    'Liste.xlsx',
  );
  assert.match(sheets.warnings![0], /Tabellenblatt „Juli“/);
});

test('reads the ITS grid with section headings, numbering and merged holidays', () => {
  const seed = seedEntries('intensiv');
  const names = [...new Set(seed.map((e) => e.doctorRaw))];
  const rows: Value[][] = [
    ['Dienstplan Internistische Intensivstation Juni 2026'],
    ['', 'Nr.', 'Name', ...Array.from({ length: 30 }, (_, i) => i + 1)],
    ...names.map((name, i) => [
      i === 0 ? 'Assistenten' : null,
      i + 1,
      name,
      ...Array.from({ length: 30 }, (_, d) => {
        const date = `2026-06-${String(d + 1).padStart(2, '0')}`;
        const code = seed.find((e) => e.doctorRaw === name && e.date === date)?.code;
        // Mustermann's holiday from 15 to 19 June is one merged cell.
        return name === 'Mustermann' && d > 14 && d < 19 ? null : (code ?? null);
      }),
    ]),
    ['Intensiv-Visite'],
    ['', 1, 'Krämer', 'H', 'Xyz'],
  ];
  assert.equal(names[0], 'Mustermann');
  const preview = parseSpreadsheet(
    excelFile({ Plan: rows }, ['A1:AG1', 'A3:A6', 'R3:V3']),
    'ITS.xlsx',
  );
  assert.equal(preview.department, 'intensiv');
  assert.equal(preview.monthLabel, 'Juni 2026');
  assert.deepEqual(
    summary(preview.entries),
    [...summary(seed), '2026-06-01 Krämer H'].sort(),
  );
  assert.equal(
    preview.entries.find((e) => e.code === 'H')?.subArea,
    'Intensiv-Visite',
  );
  assert.deepEqual(preview.warnings, [
    'Unbekannte Kürzel wurden übersprungen: Xyz.',
  ]);

  // CSV files have no merged cells, so the heading stands next to one name only.
  const csv = rows.map((row) => row.join(';')).join('\n');
  const fromCsv = parseSpreadsheet(new TextEncoder().encode(csv), 'ITS.csv');
  assert.deepEqual(fromCsv.doctors, preview.doctors);
});

test('reads the MED I Dienst grid by column, also where cells are empty', () => {
  const seed = seedEntries('kardiologie_dienst');
  const cell = (date: string, code: string) =>
    seed.find((e) => e.date === date && e.code === code)?.doctorRaw ?? null;
  const dates = Array.from(
    { length: 31 },
    (_, i) => `2026-07-${String(i + 1).padStart(2, '0')}`,
  );
  const plan = (day: (iso: string) => Value): Value[][] => [
    ['DIENSTPLAN MED I Juli 2026'],
    ['KW', 'Datum', 'Tag', 'Hausdienst', 'Hintergrund', 'Visite', 'Notiz'],
    ...dates.map((iso) => [
      28,
      day(iso),
      'Mi.',
      cell(iso, 'Hausdienst'),
      cell(iso, 'Hintergrund'),
      cell(iso, 'Visite'),
      'Fortbildung',
    ]),
  ];
  const withDates = plan((iso) => excelDate(iso, 'dd'));
  // The first days of August at the end of the sheet are not days of July.
  withDates.push([31, excelDate('2026-08-01', 'dd'), 'Sa.', 'Lindner']);
  for (const rows of [
    withDates,
    plan((iso) => Number(iso.slice(8))),
    plan((iso) => `${iso.slice(8)}.`),
  ]) {
    const preview = parseSpreadsheet(excelFile({ Plan: rows }), 'Plan.xlsx');
    assert.equal(preview.department, 'kardiologie_dienst');
    assert.equal(preview.monthLabel, 'Juli 2026');
    assert.deepEqual(summary(preview.entries), summary(seed));
  }
});

test('reads the MED I Station grid and keeps each area with its rows', () => {
  const preview = parseSpreadsheet(
    excelFile(
      {
        Plan: [
          ['Stationsbesetzung MED I Juli 2026'],
          ['Kalenderwoche', '', 'KW 28', 'KW 29', 'KW 30'],
          ['', '', '06.07. - 10.07.', '13.07. - 17.07.', '20.07. - 24.07.'],
          ['Station 7-1', 'Zimmer 1-4', 'Beispiel\nVogel (Mi.)', null, null],
          [null, 'Zimmer 5-8', null, 'Bergmann', null],
          ['CPU', '', 'Lindner', null, null],
          ['', '', null, 'Richter', null],
          ['Ambulanz', '', null, null, 'Bauer (20.07.)'],
          ['Urlaub/ZA', '', 'Mustermann', null, null],
        ],
      },
      ['A4:A5', 'C9:D9'],
    ),
    'Station.xlsx',
  );
  assert.equal(preview.department, 'kardiologie_station');
  assert.equal(preview.monthLabel, 'Juli 2026');
  const week = (monday: number, text: string) =>
    [0, 1, 2, 3, 4].map(
      (i) => `2026-07-${String(monday + i).padStart(2, '0')} ${text}`,
    );
  assert.deepEqual(
    summary(preview.entries),
    [
      ...week(6, 'Beispiel Station 7-1'),
      '2026-07-08 Vogel Station 7-1',
      ...week(13, 'Bergmann Station 7-1'),
      ...week(6, 'Lindner CPU'),
      ...week(13, 'Richter CPU'),
      '2026-07-20 Bauer Ambulanz',
      ...week(6, 'Mustermann Urlaub/ZA'),
      ...week(13, 'Mustermann Urlaub/ZA'),
    ].sort(),
  );
});

test('does not mistake a date note in the first Station row for the dates of the weeks', () => {
  const weeks = ['Kalenderwoche', 'KW 28', 'KW 29', 'KW 30'];
  const shifts: Value[][] = [
    ['CPU', 'Moser (08.07.)', null, null],
    ['HKL', null, 'Bergmann (ab 16.07.)', null],
  ];
  const expected = [
    '2026-07-08 Moser CPU',
    '2026-07-16 Bergmann HKL',
    '2026-07-17 Bergmann HKL',
  ];
  const title = ['Stationsbesetzung MED I Juli 2026'];
  for (const rows of [
    [title, weeks, ...shifts],
    [
      title,
      weeks,
      ['', 'Mo 06.07. bis Fr 10.07.', '13.07. - 17.07.', '20.07.2026'],
      ...shifts,
    ],
  ]) {
    const preview = parseSpreadsheet(excelFile({ Plan: rows }), 'Station.xlsx');
    assert.deepEqual(summary(preview.entries), expected);
  }
});

test('says which layouts work when a file has no shifts', () => {
  const preview = parseSpreadsheet(
    new TextEncoder().encode('x;y\n1;2\n'),
    'leer.csv',
  );
  assert.equal(preview.entries.length, 0);
  assert.match(preview.warnings![0], /Datum, Arzt und Dienst/);
});
