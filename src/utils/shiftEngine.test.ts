import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  buildDeterministicUid,
  calculateShiftDurationHours,
  diffSchedulePlans,
  extractDoctorsFromCell,
  generateIcsContent,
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

test('extractDoctorsFromCell parses slash pairs, parenthetical backups, and date notes', () => {
  const shared = extractDoctorsFromCell('Mustermann/Bergmann');
  assert.equal(shared.length, 2);
  assert.equal(shared[0].name, 'Mustermann');
  assert.equal(shared[1].name, 'Bergmann');

  const backup = extractDoctorsFromCell('Vogel (Krämer)');
  assert.equal(backup.length, 2);
  assert.equal(backup[0].name, 'Vogel');
  assert.equal(backup[1].name, 'Krämer');
  assert.match(backup[1].subNote ?? '', /Vertretung/);

  const dateNote = extractDoctorsFromCell('Beispiel (22.-24.)');
  assert.equal(dateNote.length, 1);
  assert.equal(dateNote[0].name, 'Beispiel');
  assert.match(dateNote[0].subNote ?? '', /22\.-24\./);
});

test('addDaysToIsoDate handles month-end and year-end rollovers accurately', () => {
  assert.equal(addDaysToIsoDate('2025-12-31', 1), '2026-01-01');
  assert.equal(addDaysToIsoDate('2026-02-28', 1), '2026-03-01');
  assert.equal(addDaysToIsoDate('2024-02-28', 1), '2024-02-29');
});

test('overnight shifts and weekend overrides compute correct end dates and durations', () => {
  const nostRule = resolveRuleForEntry('Nost', 'intensiv', DEFAULT_SHIFT_RULES);
  const nostTiming = resolveEffectiveTiming(nostRule, '2025-12-31');
  assert.equal(nostTiming.spansMidnight, true);
  assert.equal(nostTiming.endDate, '2026-01-01');
  assert.equal(nostTiming.durationHours, 12.5);

  const hausRule = resolveRuleForEntry(
    'Hausdienst',
    'kardiologie_dienst',
    DEFAULT_SHIFT_RULES
  );
  // 2026-06-22 is Monday -> weekday 16:00 - 08:30+1 (16.5h)
  const weekdayTiming = resolveEffectiveTiming(hausRule, '2026-06-22');
  assert.equal(weekdayTiming.startTime, '16:00');
  assert.equal(weekdayTiming.endTime, '08:30');
  assert.equal(weekdayTiming.endDate, '2026-06-23');
  assert.equal(weekdayTiming.durationHours, 16.5);

  // 2026-06-13 is Saturday -> weekend 08:00 - 08:30+1 (24.5h)
  const weekendTiming = resolveEffectiveTiming(hausRule, '2026-06-13');
  assert.equal(weekendTiming.startTime, '08:00');
  assert.equal(weekendTiming.endTime, '08:30');
  assert.equal(weekendTiming.endDate, '2026-06-14');
  assert.equal(weekendTiming.durationHours, 24.5);

  assert.equal(calculateShiftDurationHours('20:00', '08:30', true), 12.5);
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

test('generateIcsContent outputs valid RFC 5545 VCALENDAR with VTIMEZONE, overnight DTEND, SEQUENCE, and CANCELLED status', () => {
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

  const removedUid = buildDeterministicUid('intensiv', 'Mustermann', '2025-12-19', 'its-shift');
  const state: AppStoreState = {
    selectedDoctor: 'Mustermann',
    plans: [plan],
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
  assert.equal(events.length, 3);

  const ics = generateIcsContent(events, DEFAULT_SETTINGS, 'Mustermann');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:Europe\/Berlin/);
  // Overnight shift rolls over 2025-12-31 -> 2026-01-01
  assert.match(ics, /DTSTART;TZID=Europe\/Berlin:20251231T200000/);
  assert.match(ics, /DTEND;TZID=Europe\/Berlin:20260101T083000/);
  assert.match(ics, /SEQUENCE:2/);
  // All-day Urlaub uses VALUE=DATE with exclusive end date
  assert.match(ics, /DTSTART;VALUE=DATE:20251206/);
  assert.match(ics, /DTEND;VALUE=DATE:20251207/);
  // Cancelled event propagates STATUS:CANCELLED
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});
