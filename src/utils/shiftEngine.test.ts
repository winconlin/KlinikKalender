import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  buildDeterministicUid,
  calculateShiftDurationHours,
  diffSchedulePlans,
  extractDoctorsFromCell,
  generateIcsContent,
  isValidDoctorName,
  normalizeDoctorName,
  resolveCalendarEventsForDoctor,
  resolveEffectiveTiming,
  resolveRuleForEntry,
} from './shiftEngine';
import { DEFAULT_SETTINGS, DEFAULT_SHIFT_RULES } from '../data/defaultShiftRules';
import { AppStoreState, SchedulePlan } from '../types/schedule';

test('normalizeDoctorName strips percentages, titles, and fixes German umlaut variants', () => {
  assert.equal(normalizeDoctorName('Lindner 80%'), 'Lindner');
  assert.equal(normalizeDoctorName('Dr. Mustermann'), 'Mustermann');
  assert.equal(normalizeDoctorName('Mueller'), 'Müller');
  assert.equal(normalizeDoctorName('Schaefer'), 'Schäfer');
  assert.equal(normalizeDoctorName('Beispiel 50%'), 'Beispiel');
});

test('isValidDoctorName rejects dates, weekdays, and clinical roles/areas', () => {
  assert.equal(isValidDoctorName('Mustermann'), true);
  assert.equal(isValidDoctorName('Müller-Weber'), true);
  assert.equal(isValidDoctorName('07.12.'), false);
  assert.equal(isValidDoctorName('13.01.'), false);
  assert.equal(isValidDoctorName('25./26.'), false);
  assert.equal(isValidDoctorName('Mi.'), false);
  assert.equal(isValidDoctorName('Notarzt'), false);
  assert.equal(isValidDoctorName('ZNA'), false);
  assert.equal(isValidDoctorName('bis 06.01.'), false);
  assert.equal(isValidDoctorName('ab 06.01.'), false);
});

test('extractDoctorsFromCell parses slash pairs, parenthetical backups, and ignores non-doctor parentheticals', () => {
  const shared = extractDoctorsFromCell('Mustermann/Bergmann');
  assert.equal(shared.length, 2);
  assert.equal(shared[0].name, 'Mustermann');
  assert.equal(shared[1].name, 'Bergmann');

  const backup = extractDoctorsFromCell('Vogel (Krämer)');
  assert.equal(backup.length, 2);
  assert.equal(backup[0].name, 'Vogel');
  assert.equal(backup[1].name, 'Krämer');
  assert.match(backup[1].subNote ?? '', /Vertretung/);

  for (const [cell, expectedNote] of [
    ['Beispiel (22.-24.)', '22.-24.'],
    ['Beispiel (07.12.)', '07.12.'],
    ['Beispiel (13.01.)', '13.01.'],
    ['Beispiel (25./26.)', '25./26.'],
    ['Beispiel (Mi.)', 'Mi.'],
    ['Beispiel (Notarzt)', 'Notarzt'],
    ['Beispiel (ZNA)', 'ZNA'],
    ['Beispiel (bis 06.01.)', 'bis 06.01.'],
    ['Beispiel (ab 06.01.)', 'ab 06.01.'],
  ]) {
    const parsed = extractDoctorsFromCell(cell);
    assert.equal(parsed.length, 1, `Expected 1 doctor for "${cell}"`);
    assert.equal(parsed[0].name, 'Beispiel');
    assert.equal(parsed[0].subNote, expectedNote);
  }
});

test('addDaysToIsoDate handles month-end and year-end rollovers accurately', () => {
  assert.equal(addDaysToIsoDate('2025-12-31', 1), '2026-01-01');
  assert.equal(addDaysToIsoDate('2026-02-28', 1), '2026-03-01');
  assert.equal(addDaysToIsoDate('2024-02-28', 1), '2024-02-29');
});

test('Intensivstation and MED I rules compute exact Mo-Do, Fr, Sa, So times and durations', () => {
  // Intensivstation Nost: 21:00 - 08:00 (+1T) = 11h
  const nostRule = resolveRuleForEntry('Nost', 'intensiv', DEFAULT_SHIFT_RULES);
  const nostTiming = resolveEffectiveTiming(nostRule, '2025-12-31');
  assert.equal(nostTiming.startTime, '21:00');
  assert.equal(nostTiming.endTime, '08:00');
  assert.equal(nostTiming.spansMidnight, true);
  assert.equal(nostTiming.endDate, '2026-01-01');
  assert.equal(nostTiming.durationHours, 11);

  // Intensivstation all-day codes (ZA, B, K, Otc, NA)
  for (const code of ['ZA', 'B', 'K', 'Otc', 'NA']) {
    const r = resolveRuleForEntry(code, 'intensiv', DEFAULT_SHIFT_RULES);
    assert.equal(r.allDay, true, `Expected ${code} to be all-day`);
  }

  // MED I Hausdienst: Mo-Do 15:00-08:00, Fr 15:00-09:00, Sa 09:00-08:30, So 08:30-08:00
  const hausRule = resolveRuleForEntry('Hausdienst', 'kardiologie_dienst', DEFAULT_SHIFT_RULES);
  const hausMon = resolveEffectiveTiming(hausRule, '2026-12-07'); // Mon
  assert.equal(hausMon.startTime, '15:00');
  assert.equal(hausMon.endTime, '08:00');
  assert.equal(hausMon.endDate, '2026-12-08');
  assert.equal(hausMon.durationHours, 17);

  const hausFri = resolveEffectiveTiming(hausRule, '2026-12-11'); // Fri
  assert.equal(hausFri.startTime, '15:00');
  assert.equal(hausFri.endTime, '09:00');
  assert.equal(hausFri.endDate, '2026-12-12');
  assert.equal(hausFri.durationHours, 18);

  const hausSat = resolveEffectiveTiming(hausRule, '2026-12-12'); // Sat
  assert.equal(hausSat.startTime, '09:00');
  assert.equal(hausSat.endTime, '08:30');
  assert.equal(hausSat.endDate, '2026-12-13');
  assert.equal(hausSat.durationHours, 23.5);

  const hausSun = resolveEffectiveTiming(hausRule, '2026-12-13'); // Sun
  assert.equal(hausSun.startTime, '08:30');
  assert.equal(hausSun.endTime, '08:00');
  assert.equal(hausSun.endDate, '2026-12-14');
  assert.equal(hausSun.durationHours, 23.5);

  // MED I Hintergrund: Mo-Do 16:30-08:00, Fr 16:30-09:00, Sa 09:00-08:30, So 08:30-08:00
  const hgRule = resolveRuleForEntry('Hintergrund', 'kardiologie_dienst', DEFAULT_SHIFT_RULES);
  const hgThu = resolveEffectiveTiming(hgRule, '2026-12-10'); // Thu
  assert.equal(hgThu.startTime, '16:30');
  assert.equal(hgThu.endTime, '08:00');
  assert.equal(hgThu.durationHours, 15.5);

  const hgFri = resolveEffectiveTiming(hgRule, '2026-12-11'); // Fri
  assert.equal(hgFri.startTime, '16:30');
  assert.equal(hgFri.endTime, '09:00');
  assert.equal(hgFri.durationHours, 16.5);

  const hgSat = resolveEffectiveTiming(hgRule, '2026-12-12'); // Sat
  assert.equal(hgSat.startTime, '09:00');
  assert.equal(hgSat.endTime, '08:30');
  assert.equal(hgSat.durationHours, 23.5);

  const hgSun = resolveEffectiveTiming(hgRule, '2026-12-13'); // Sun
  assert.equal(hgSun.startTime, '08:30');
  assert.equal(hgSun.endTime, '08:00');
  assert.equal(hgSun.durationHours, 23.5);

  // MED I Visite: 09:00-12:00
  const visiteRule = resolveRuleForEntry('Visite', 'kardiologie_dienst', DEFAULT_SHIFT_RULES);
  const visiteSat = resolveEffectiveTiming(visiteRule, '2026-12-12');
  assert.equal(visiteSat.startTime, '09:00');
  assert.equal(visiteSat.endTime, '12:00');
  assert.equal(visiteSat.durationHours, 3);

  // MED I Stationsplan: 08:00-16:30
  const stRule = resolveRuleForEntry('Station 7-1', 'kardiologie_station', DEFAULT_SHIFT_RULES);
  const stMon = resolveEffectiveTiming(stRule, '2026-12-07');
  assert.equal(stMon.startTime, '08:00');
  assert.equal(stMon.endTime, '16:30');
  assert.equal(stMon.durationHours, 8.5);

  assert.equal(calculateShiftDurationHours('21:00', '08:00', true), 11);
});

test('diffSchedulePlans detects added, modified, and removed shifts with incrementing SEQUENCE', () => {
  const v1: SchedulePlan = {
    id: 'plan-v1',
    department: 'intensiv',
    departmentLabel: 'Intensivstation (ITS)',
    year: 2026,
    month: 6,
    monthLabel: 'Juni 2026',
    version: 1,
    fileName: 'Demo_v1.pdf',
    importedAt: '2026-05-01T10:00:00Z',
    sourceFormat: 'pdf',
    doctors: ['Mustermann'],
    entries: [
      { date: '2026-06-01', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Fost' },
      { date: '2026-06-02', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Fost' },
      { date: '2026-06-03', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Nost' },
    ],
  };

  const v2: SchedulePlan = {
    ...v1,
    id: 'plan-v2',
    version: 2,
    fileName: 'Demo_v2.pdf',
    entries: [
      { date: '2026-06-01', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Fost' }, // unchanged
      { date: '2026-06-02', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Sost' }, // modified
      // 2026-06-03 removed
      { date: '2026-06-04', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Nwest' }, // added
    ],
  };

  const diff = diffSchedulePlans(v1, v2, {}, {}, DEFAULT_SHIFT_RULES);
  assert.equal(diff.summaryCounts.unchanged, 1);
  assert.equal(diff.summaryCounts.modified, 1);
  assert.equal(diff.summaryCounts.removed, 1);
  assert.equal(diff.summaryCounts.added, 1);

  const modifiedUid = buildDeterministicUid('intensiv', 'Mustermann', '2026-06-02', 'its-shift');
  const removedUid = buildDeterministicUid('intensiv', 'Mustermann', '2026-06-03', 'its-shift');
  assert.equal(diff.nextUidSequences[modifiedUid], 1);
  assert.equal(diff.nextUidSequences[removedUid], 1);
  assert.ok(diff.nextCancelledEvents[removedUid]);
  assert.equal(diff.nextCancelledEvents[removedUid].code, 'Nost');
});

test('generateIcsContent outputs valid RFC 5545 VCALENDAR with VTIMEZONE, overnight DTEND, Zimmer info, SEQUENCE, and CANCELLED status', () => {
  const plan: SchedulePlan = {
    id: 'plan-ics-test',
    department: 'intensiv',
    departmentLabel: 'Intensivstation (ITS)',
    year: 2025,
    month: 12,
    monthLabel: 'Dezember 2025',
    version: 2,
    fileName: 'Demo_12-2025.pdf',
    importedAt: '2025-11-10T10:00:00Z',
    sourceFormat: 'pdf',
    doctors: ['Mustermann'],
    entries: [
      { date: '2025-12-31', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'Nwest' },
      { date: '2025-12-06', doctorRaw: 'Mustermann', doctorNormalized: 'Mustermann', code: 'U' },
    ],
  };

  const stationPlan: SchedulePlan = {
    id: 'plan-station-test',
    department: 'kardiologie_station',
    departmentLabel: 'Kardiologie MED I – Stationsbesetzung',
    year: 2025,
    month: 12,
    monthLabel: 'Dezember 2025',
    version: 1,
    fileName: 'Demo_Stationsplan_12-25.pdf',
    importedAt: '2025-11-10T10:00:00Z',
    sourceFormat: 'pdf',
    doctors: ['Mustermann'],
    entries: [
      {
        date: '2025-12-08',
        doctorRaw: 'Mustermann',
        doctorNormalized: 'Mustermann',
        code: 'Station 7-1',
        subArea: 'Zimmer 5-8 · KW 50',
      },
    ],
  };

  const removedUid = buildDeterministicUid('intensiv', 'Mustermann', '2025-12-19', 'its-shift');
  const state: AppStoreState = {
    selectedDoctor: 'Mustermann',
    plans: [plan, stationPlan],
    changes: [],
    uidSequences: {
      [buildDeterministicUid('intensiv', 'Mustermann', '2025-12-31', 'its-shift')]: 2,
      [removedUid]: 1,
    },
    cancelledEvents: {
      [removedUid]: {
        uid: removedUid,
        sequence: 1,
        department: 'intensiv',
        departmentLabel: 'Intensivstation (ITS)',
        doctorNormalized: 'Mustermann',
        date: '2025-12-19',
        code: 'Sost',
        summary: 'ITS: Spätdienst Ost',
        cancelledAt: '2025-11-10T10:00:00Z',
      },
    },
    settings: DEFAULT_SETTINGS,
  };

  const events = resolveCalendarEventsForDoctor(state, 'Mustermann');
  assert.equal(events.length, 4);

  const ics = generateIcsContent(events, DEFAULT_SETTINGS, 'Mustermann');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:Europe\/Berlin/);
  // Overnight shift rolls over 2025-12-31 21:00 -> 2026-01-01 08:00
  assert.match(ics, /DTSTART;TZID=Europe\/Berlin:20251231T210000/);
  assert.match(ics, /DTEND;TZID=Europe\/Berlin:20260101T080000/);
  assert.match(ics, /SEQUENCE:2/);
  // Station event carries 08:00-16:30 and Zimmer 5-8
  assert.match(ics, /DTSTART;TZID=Europe\/Berlin:20251208T080000/);
  assert.match(ics, /DTEND;TZID=Europe\/Berlin:20251208T163000/);
  assert.match(ics, /Zimmer 5-8/);
  // All-day Urlaub uses VALUE=DATE with exclusive end date
  assert.match(ics, /DTSTART;VALUE=DATE:20251206/);
  assert.match(ics, /DTEND;VALUE=DATE:20251207/);
  // Cancelled event propagates STATUS:CANCELLED
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});
