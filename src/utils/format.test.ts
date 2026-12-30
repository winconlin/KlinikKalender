import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDate,
  formatHours,
  formatShortDate,
  formatSubArea,
} from './format';

test('dates are shown in German order with their weekday', () => {
  assert.equal(formatDate('2026-07-05'), 'So, 05.07.2026');
  assert.equal(formatShortDate('2026-07-05'), 'So, 05.07.');
  assert.equal(formatDate('unbekannt'), 'unbekannt');
});

test('hours use a decimal comma and at most one decimal', () => {
  assert.equal(formatHours(23.5), '23,5 h');
  assert.equal(formatHours(17), '17 h');
});

test('formatSubArea drops the calendar week and the separator characters', () => {
  assert.equal(formatSubArea('Zimmer 8-10 · KW 30'), 'Zimmer 8-10');
  assert.equal(formatSubArea('KW 28'), '');
  assert.equal(
    formatSubArea('Zimmer 1-4 · Vertretung · KW 27'),
    'Zimmer 1-4, Vertretung',
  );
  assert.equal(formatSubArea(undefined), '');
});
