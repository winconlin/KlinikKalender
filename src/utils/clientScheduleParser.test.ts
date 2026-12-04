import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePositionedPdfItems,
  PositionedTextItem,
} from './clientScheduleParser';

test('clientScheduleParser accurately parses Intensivstation positioned PDF grid offline', () => {
  const items: PositionedTextItem[] = [
    { str: 'Dienstplan Internistische Intensivstation Januar 2026', x: 40, y: 760, width: 280 },
    // Day header row 01..20
    ...Array.from({ length: 20 }, (_, i) => ({
      str: String(i + 1).padStart(2, '0'),
      x: 120 + i * 24,
      y: 720,
      width: 14,
    })),
    // Row 1: Mustermann
    { str: 'Mustermann', x: 30, y: 690, width: 65 },
    { str: 'Sost', x: 120 + 4 * 24, y: 690, width: 16 }, // Day 05
    { str: 'Sost', x: 120 + 5 * 24, y: 690, width: 16 }, // Day 06
    // Row 2: Bergmann
    { str: 'Bergmann', x: 30, y: 670, width: 60 },
    { str: 'Nost', x: 120 + 0 * 24, y: 670, width: 16 }, // Day 01
  ];

  const preview = parsePositionedPdfItems(items, 'Demo_Intensiv_01-2026.pdf');
  assert.equal(preview.department, 'intensiv');
  assert.equal(preview.year, 2026);
  assert.equal(preview.month, 1);

  const mustermannEntries = preview.entries.filter(
    (e) => e.doctorNormalized === 'Mustermann'
  );
  assert.deepEqual(
    mustermannEntries.map((e) => `${e.date}:${e.code}`).sort(),
    ['2026-01-05:Sost', '2026-01-06:Sost']
  );

  const bergmannEntries = preview.entries.filter(
    (e) => e.doctorNormalized === 'Bergmann'
  );
  assert.ok(
    bergmannEntries.some((e) => e.date === '2026-01-01' && e.code === 'Nost')
  );
});

test('clientScheduleParser accurately parses Kardiologie MED I Dienstplan columns offline', () => {
  const items: PositionedTextItem[] = [
    { str: 'DIENSTPLAN MED I Juni 2026', x: 60, y: 760, width: 200 },
    { str: 'Hausdienst', x: 160, y: 720, width: 60 },
    { str: 'Hintergrund', x: 290, y: 720, width: 65 },
    { str: 'Visite', x: 420, y: 720, width: 40 },
    // 05. Fr.
    { str: '05.', x: 40, y: 690, width: 18 },
    { str: 'Fr.', x: 75, y: 690, width: 16 },
    { str: 'Beispiel', x: 160, y: 690, width: 50 },
    { str: 'Vogel', x: 290, y: 690, width: 35 },
    { str: '(Krämer)', x: 330, y: 690, width: 45 },
    // 13. Sa.
    { str: '13.', x: 40, y: 660, width: 18 },
    { str: 'Sa.', x: 75, y: 660, width: 16 },
    { str: 'Mustermann', x: 160, y: 660, width: 65 },
    { str: 'Richter', x: 290, y: 660, width: 45 },
    { str: 'Bauer', x: 420, y: 660, width: 40 },
  ];

  const preview = parsePositionedPdfItems(items, 'Demo_Dienstplan_06-26.pdf');
  assert.equal(preview.department, 'kardiologie_dienst');
  assert.equal(preview.year, 2026);
  assert.equal(preview.month, 6);

  assert.ok(
    preview.entries.some(
      (e) =>
        e.date === '2026-06-13' &&
        e.doctorNormalized === 'Mustermann' &&
        e.code === 'Hausdienst'
    )
  );
  // Check backup extraction "Vogel (Krämer)" on 05.06.
  assert.ok(
    preview.entries.some(
      (e) =>
        e.date === '2026-06-05' &&
        e.doctorNormalized === 'Krämer' &&
        e.code === 'Hintergrund'
    )
  );
  // Check Visite column on 13.06.
  assert.ok(
    preview.entries.some(
      (e) =>
        e.date === '2026-06-13' &&
        e.doctorNormalized === 'Bauer' &&
        e.code === 'Visite'
    )
  );
});

test('clientScheduleParser accurately parses MED I Stationsbesetzung weekly columns offline', () => {
  const items: PositionedTextItem[] = [
    { str: 'Stationsbesetzung MED I September 2026', x: 40, y: 760, width: 240 },
    { str: 'Kalenderwoche', x: 40, y: 720, width: 80 },
    { str: '37', x: 180, y: 720, width: 16 },
    { str: '38', x: 280, y: 720, width: 16 },
    { str: '39', x: 380, y: 720, width: 16 },
    { str: '40', x: 480, y: 720, width: 16 },
    // Date row beneath KW row
    { str: '07.09.26', x: 170, y: 702, width: 45 },
    { str: '14.09.26', x: 270, y: 702, width: 45 },
    { str: '21.09.26', x: 370, y: 702, width: 45 },
    { str: '28.09.26', x: 470, y: 702, width: 45 },
    // CPU row
    { str: 'CPU', x: 40, y: 660, width: 30 },
    { str: 'Mustermann', x: 270, y: 660, width: 65 },
    { str: 'Mustermann', x: 370, y: 660, width: 65 },
    // Echokardiographie row
    { str: 'Echokardiographie', x: 40, y: 620, width: 95 },
    { str: 'Mustermann', x: 470, y: 620, width: 65 },
  ];

  const preview = parsePositionedPdfItems(items, 'Demo_Stationsbesetzung_09-26.pdf');
  assert.equal(preview.department, 'kardiologie_station');
  assert.equal(preview.year, 2026);
  assert.equal(preview.month, 9);

  const mustermannCpu = preview.entries.filter(
    (e) => e.doctorNormalized === 'Mustermann' && e.code === 'CPU'
  );
  // KW 38 (14.09.-18.09.) + KW 39 (21.09.-25.09.) = 10 weekday entries
  assert.equal(mustermannCpu.length, 10);

  const mustermannEcho = preview.entries.filter(
    (e) =>
      e.doctorNormalized === 'Mustermann' && e.code === 'Echokardiographie'
  );
  // KW 40 (28.09.-02.10.) = 5 weekday entries
  assert.equal(mustermannEcho.length, 5);
});

test('clientScheduleParser corrects PDF header year typo using weekday alignment and ignores Notarzt note as doctor', () => {
  const items: PositionedTextItem[] = [
    // Typo in header: says "Dezember 2027", but 01. Di. is December 2026!
    { str: 'DIENSTPLAN MED I', x: 180, y: 760, width: 120 },
    { str: 'Dezember 2027', x: 200, y: 740, width: 90 },
    { str: 'Hausdienst', x: 160, y: 720, width: 60 },
    { str: 'Hintergrund', x: 290, y: 720, width: 65 },
    { str: 'Visite', x: 420, y: 720, width: 40 },
    { str: '01.', x: 40, y: 690, width: 18 },
    { str: 'Di.', x: 75, y: 690, width: 16 },
    { str: 'Mustermann', x: 160, y: 690, width: 65 },
    { str: 'Bergmann', x: 290, y: 690, width: 60 },
    { str: 'Beispiel (Notarzt)', x: 420, y: 690, width: 95 },
  ];

  const preview = parsePositionedPdfItems(items, 'Dienstplan 12-26.pdf');
  assert.equal(preview.year, 2026);
  assert.equal(preview.month, 12);
  assert.equal(preview.doctors.includes('Notarzt'), false);
  const visite = preview.entries.find((e) => e.code === 'Visite');
  assert.equal(visite?.doctorNormalized, 'Beispiel');
  assert.equal(visite?.subArea, 'Notarzt');
});

test('clientScheduleParser infers year via KW Monday dates, maps Zimmer rows, and filters partial-week notes', () => {
  const items: PositionedTextItem[] = [
    // No year in header! 04.01. is Monday in 2027.
    { str: 'Stationsbesetzung MED I', x: 40, y: 780, width: 160 },
    { str: 'Januar', x: 250, y: 780, width: 50 },
    { str: 'Kalenderwoche', x: 40, y: 740, width: 80 },
    { str: '1', x: 220, y: 740, width: 10 },
    { str: '2', x: 340, y: 740, width: 10 },
    { str: '3', x: 460, y: 740, width: 10 },
    { str: '4', x: 580, y: 740, width: 10 },
    { str: '04.01. - 08.01.', x: 200, y: 722, width: 70 },
    { str: '11.01. - 15.01.', x: 320, y: 722, width: 70 },
    { str: '18.01. - 22.01.', x: 440, y: 722, width: 70 },
    { str: '25.01. - 29.01.', x: 560, y: 722, width: 70 },
    // Station 7-1 with Zimmer rows
    { str: 'Station 7-1', x: 40, y: 670, width: 60 },
    { str: 'Zimmer 1-4', x: 110, y: 690, width: 55 },
    { str: 'Mustermann', x: 210, y: 690, width: 65 },
    { str: 'Zimmer 5-8', x: 110, y: 670, width: 55 },
    { str: 'Bergmann', x: 210, y: 670, width: 60 },
    { str: 'Zimmer 13-18', x: 110, y: 650, width: 65 },
    { str: 'Vogel (Mi.)', x: 210, y: 650, width: 60 },
    // Urlaub/ZA with exact date, slash days, and ZNA
    { str: 'Urlaub/ZA', x: 40, y: 580, width: 55 },
    { str: 'Beispiel (13.01.)', x: 330, y: 580, width: 85 },
    { str: 'Richter (ZNA)', x: 330, y: 560, width: 70 },
    { str: 'Bauer (25./26.)', x: 570, y: 580, width: 80 },
  ];

  // Test even with space-separated filename or no date in filename
  const preview = parsePositionedPdfItems(items, 'Stationsplan 01-27.pdf');
  assert.equal(preview.department, 'kardiologie_station');
  assert.equal(preview.year, 2027);
  assert.equal(preview.month, 1);

  // No bogus doctor names
  for (const bogus of ['13.01.', '25./26.', 'Mi.', 'ZNA']) {
    assert.equal(preview.doctors.includes(bogus), false, `Unexpected bogus doctor: ${bogus}`);
  }

  // Mustermann gets Zimmer 1-4 for Mon..Fri of KW 1
  const mustermann = preview.entries.filter((e) => e.doctorNormalized === 'Mustermann');
  assert.equal(mustermann.length, 5);
  assert.match(mustermann[0].subArea ?? '', /Zimmer 1-4/);

  // Vogel (Mi.) gets ONLY Wednesday 2027-01-06 with Zimmer 13-18
  const vogel = preview.entries.filter((e) => e.doctorNormalized === 'Vogel');
  assert.deepEqual(
    vogel.map((e) => e.date),
    ['2027-01-06']
  );
  assert.match(vogel[0].subArea ?? '', /Zimmer 13-18/);

  // Beispiel (13.01.) gets ONLY 2027-01-13
  const beispiel = preview.entries.filter((e) => e.doctorNormalized === 'Beispiel');
  assert.deepEqual(
    beispiel.map((e) => e.date),
    ['2027-01-13']
  );

  // Bauer (25./26.) gets ONLY 2027-01-25 and 2027-01-26
  const bauer = preview.entries.filter((e) => e.doctorNormalized === 'Bauer');
  assert.deepEqual(
    bauer.map((e) => e.date),
    ['2027-01-25', '2027-01-26']
  );
});

