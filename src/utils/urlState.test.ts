import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHash, parseHash } from './urlState';

test('a tab and its filters survive a round trip through the URL', () => {
  const params = new URLSearchParams({ monat: '2026-07', ansicht: 'liste' });
  const hash = buildHash('calendar', params);
  assert.equal(hash, '#kalender?monat=2026-07&ansicht=liste');
  const parsed = parseHash(hash);
  assert.equal(parsed.tab, 'calendar');
  assert.equal(parsed.params.get('monat'), '2026-07');
});

test('empty and unknown hashes open the calendar', () => {
  assert.equal(parseHash('').tab, 'calendar');
  assert.equal(parseHash('#gibt-es-nicht').tab, 'calendar');
  assert.equal(buildHash('settings', new URLSearchParams()), '#dienstzeiten');
});
