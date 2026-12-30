import test from 'node:test';
import assert from 'node:assert/strict';
import { keepOnlyText } from './photoImage';
import { OcrLine } from './photoLayout';
import { addMissedCodes, parsePhoto } from './photoParser';

type Cell = [text: string, x: number, y: number];

/** Words as Tesseract returns them, seen through a tilted camera if asked. */
function photograph(cells: Cell[], tilted = false): OcrLine[] {
  const project = (x: number, y: number): [number, number] => {
    if (!tilted) return [x, y];
    const w = 1 + 0.00008 * x + 0.00006 * y;
    return [(x + 0.04 * y) / w, (y - 0.03 * x) / w];
  };
  return cells.map(([text, x, y]) => {
    const [x0, y0] = project(x, y);
    const [x1, y1] = project(x + text.length * 12, y);
    return {
      baseline: { x0, y0, x1, y1 },
      rowAttributes: { rowHeight: 24 },
      words: [{ text, bbox: { x0, y0: y0 - 20, x1, y1 } }],
    };
  });
}

const pad = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['Mi.', 'Do.', 'Fr.', 'Sa.', 'So.', 'Mo.', 'Di.'];

/** A duty plan for July 2026. On the 4th the column Hintergrund is empty. */
function dutyPlan(): Cell[] {
  const cells: Cell[] = [
    ['DIENSTPLAN', 0, 0],
    ['MED', 140, 0],
    ['Juli', 0, 40],
    ['2026', 60, 40],
    ['Hausdienst', 200, 90],
    ['Hintergrund', 480, 90],
    ['Visite', 760, 90],
  ];
  for (let day = 1; day <= 31; day++) {
    const y = 90 + 45 * day;
    cells.push([`${pad(day)}.`, 0, y], [WEEKDAYS[(day - 1) % 7], 90, y]);
    cells.push(['Lindner', 200, y]);
    if (day !== 4) cells.push(['Vogel', 480, y]);
    if (day === 4) cells.push(['Bauer', 760, y]);
  }
  return cells;
}

const shifts = (lines: OcrLine[], date: string) =>
  parsePhoto(lines, 'foto.jpg')
    .entries.filter((e) => e.date === date)
    .map((e) => `${e.doctorNormalized} ${e.code}`)
    .sort();

test('an empty column does not move the next one', () => {
  for (const tilted of [false, true]) {
    const lines = photograph(dutyPlan(), tilted);
    assert.deepEqual(shifts(lines, '2026-07-04'), ['Bauer Visite', 'Lindner Hausdienst']);
    assert.deepEqual(shifts(lines, '2026-07-31'), ['Lindner Hausdienst', 'Vogel Hintergrund']);
    assert.equal(parsePhoto(lines, 'foto.jpg').entries.length, 62);
  }
});

test('a visit is left out rather than misfiled if its heading was not read', () => {
  const lines = photograph(dutyPlan().filter(([text]) => text !== 'Visite'));
  assert.deepEqual(shifts(lines, '2026-07-04'), ['Lindner Hausdienst']);
});

test('misread and missing days are filled in', () => {
  const cells = dutyPlan().flatMap((cell): Cell[] => {
    if (cell[0] === '05.') return [['DH', cell[1], cell[2]]];
    if (cell[0] === '11.') return [['21.', cell[1], cell[2]]];
    if (cell[0] === '17.') return [];
    return [cell];
  });
  const lines = photograph(cells, true);
  for (const date of ['2026-07-05', '2026-07-11', '2026-07-17', '2026-07-21']) {
    assert.deepEqual(shifts(lines, date), ['Lindner Hausdienst', 'Vogel Hintergrund'], date);
  }
});

test('a misread last day does not become another day', () => {
  // The 30th was read as 31 and the 31st not at all.
  const cells = dutyPlan()
    .filter(([text]) => text !== '31.')
    .map((cell): Cell => (cell[0] === '30.' ? ['31.', cell[1], cell[2]] : cell));
  const lines = photograph(cells);
  for (const date of ['2026-07-30', '2026-07-31']) {
    assert.deepEqual(shifts(lines, date), ['Lindner Hausdienst', 'Vogel Hintergrund'], date);
  }
});

test('an unreadable month is pointed out', () => {
  const warnings = (cells: Cell[]) => parsePhoto(photograph(cells), 'foto.jpg').warnings ?? [];
  assert.equal(warnings(dutyPlan()).length, 1);
  assert.match(warnings(dutyPlan().filter(([t]) => t !== 'Juli'))[1], /Monat/);
});

test('neighbouring cells of the station plan stay apart', () => {
  const cells: Cell[] = [
    ['Stationsbesetzung', 0, 0],
    ['Juli', 300, 0],
    ['2026', 380, 0],
    ['Kalenderwoche', 0, 50],
    ['Station', 0, 150],
    ['7-1', 95, 150],
    ['Zimmer', 160, 150],
    ['5', 245, 150],
    ['8', 270, 150],
  ];
  [28, 29, 30].forEach((week, i) => {
    cells.push([String(week), 400 + 170 * i, 50], [`${pad(6 + 7 * i)}.07.`, 400 + 170 * i, 100]);
  });
  // The two names nearly touch.
  cells.push(['Weidenmüller', 402, 150], ['Vogel', 555, 150]);
  assert.deepEqual(shifts(photograph(cells), '2026-07-06'), ['Weidenmüller Station 7-1']);
  assert.deepEqual(shifts(photograph(cells), '2026-07-13'), ['Vogel Station 7-1']);
});

test('the ICU plan keeps days, wrapped names and codes together', () => {
  const cells: Cell[] = [
    ['Intensivstation', 0, 0],
    ['Juni', 200, 0],
    ['2026', 260, 0],
    ['Oberärzte', -40, 170],
    ['Mustermann', 100, 100],
    ['Lindner', 100, 140],
    ['80%', 100, 166],
  ];
  for (let day = 1; day <= 30; day++) {
    // The header of the 12th was not read, that of the 13th was misread.
    if (day !== 12) cells.push([day === 13 ? 'u' : pad(day), 220 + 60 * day, 50]);
  }
  cells.push(['Fost', 220 + 60 * 12, 100], ['uU', 220 + 60 * 13, 100]);
  cells.push(['Nost', 220 + 60 * 14, 153]);
  const { entries } = parsePhoto(photograph(cells, true), 'foto.jpg');
  assert.deepEqual(
    entries.map((e) => `${e.date} ${e.doctorNormalized} ${e.code}`).sort(),
    ['2026-06-12 Mustermann Fost', '2026-06-13 Mustermann U', '2026-06-14 Lindner Nost'],
  );
});

test('a second reading adds only codes in places that were empty', () => {
  const first = photograph([['Fost', 100, 50]]);
  const second = photograph([
    ['Sost', 104, 50],
    ['U', 200, 50],
    ['Fleck', 300, 50],
  ]);
  const words = addMissedCodes(first, second).flatMap((l) => l.words.map((w) => w.text));
  assert.deepEqual(words, ['Fost', 'U']);
});

test('a photographed list with full dates is still read', () => {
  const lines = photograph([
    ['Intensivstation', 0, 0],
    ['05.07.2026', 0, 50],
    ['Krämer', 200, 50],
    ['Fost', 400, 50],
  ]);
  assert.deepEqual(shifts(lines, '2026-07-05'), ['Krämer Fost']);
});

test('table borders and the edge of a shadow disappear, letters stay', () => {
  const width = 400;
  const height = 300;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const paint = (x0: number, y0: number, x1: number, y1: number, shade: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) data.fill(shade, 4 * (y * width + x), 4 * (y * width + x) + 3);
    }
  };
  paint(200, 0, 400, 300, 140);
  paint(20, 100, 380, 102, 40);
  paint(100, 20, 102, 280, 40);
  paint(60, 60, 63, 72, 20);
  paint(300, 60, 303, 72, 20);
  keepOnlyText({ data, width, height });
  const at = (x: number, y: number) => data[4 * (y * width + x)];
  assert.equal(at(50, 101), 255, 'horizontal border');
  assert.equal(at(101, 200), 255, 'vertical border');
  assert.equal(at(200, 200), 255, 'edge of the shadow');
  assert.ok(at(61, 66) < 80, 'letter in the light');
  assert.ok(at(301, 66) < 80, 'letter in the shadow');
});
