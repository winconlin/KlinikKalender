const WEEKDAYS_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** "2026-07-05" -> "So, 05.07.2026" */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  const weekday =
    WEEKDAYS_DE[
      new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay()
    ];
  return `${weekday}, ${d}.${m}.${y}`;
}

/** "2026-07-05" -> "So, 05.07." */
export function formatShortDate(iso: string): string {
  return formatDate(iso).replace(/\d{4}$/, '');
}

export function formatHours(hours: number): string {
  return `${(Math.round(hours * 10) / 10).toLocaleString('de-DE')} h`;
}

/**
 * Plan entries store their area as "Zimmer 8-10 · KW 30". That string is part of
 * the change detection, so it is only rewritten for display. The calendar week
 * is dropped because every entry is shown next to its date.
 */
export function formatSubArea(subArea?: string): string {
  if (!subArea) return '';
  return subArea
    .split(' · ')
    .filter((part) => !/^KW\s*\d+$/i.test(part.trim()))
    .join(', ');
}
