import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CalendarEvent, DepartmentType, SchedulePlan } from '../types/schedule';
import {
  DEPARTMENT_SHORT_LABELS,
  MONTH_NAMES_DE,
  getDepartmentOptions,
} from '../data/defaultShiftRules';
import { navigateToTab, useUrlOption, useUrlParam } from '../utils/urlState';
import { formatHours, formatShortDate, formatSubArea } from '../utils/format';
import { ChangeStatus } from './ChangeStatus';
import { EventDialog } from './EventDialog';
import {
  SegmentedControl,
  card,
  iconButton,
  primaryButton,
  secondaryButton,
} from './ui';

interface CalendarDashboardProps {
  selectedDoctor: string;
  events: CalendarEvent[];
  plans: SchedulePlan[];
}

const WEEKDAYS_DE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const VIEW_OPTIONS = [
  ['monat', 'Monat'],
  ['liste', 'Liste'],
] as const;

function toPeriod(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function formatPeriod(period: string): string {
  const [year, month] = period.split('-');
  return `${MONTH_NAMES_DE[Number(month) - 1]} ${year}`;
}

function shiftPeriod(period: string, delta: number): string {
  const [year, month] = period.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return toPeriod(date.getUTCFullYear(), date.getUTCMonth() + 1);
}

/** The current month if a plan covers it, otherwise the newest month with a plan. */
function getDefaultPeriod(loadedPeriods: string[]): string {
  const now = new Date();
  const current = toPeriod(now.getFullYear(), now.getMonth() + 1);
  if (loadedPeriods.length === 0 || loadedPeriods.includes(current)) {
    return current;
  }
  return loadedPeriods[loadedPeriods.length - 1];
}

/** Color separates the three things that matter for planning: day, night, off. */
function getEventColors(ev: CalendarEvent): string {
  if (ev.status === 'CANCELLED')
    return 'bg-red-100 text-red-800 hover:bg-red-200';
  if (ev.category === 'frei') {
    return 'bg-slate-200/70 text-slate-700 hover:bg-slate-200';
  }
  if (ev.spansMidnight) {
    return 'bg-indigo-100 text-indigo-950 hover:bg-indigo-200';
  }
  return 'bg-teal-100/70 text-teal-950 hover:bg-teal-100';
}

function EventTime({ event }: { event: CalendarEvent }) {
  if (event.allDay) return <>Ganztägig</>;
  return (
    <>
      {event.startTime}–{event.endTime}
      {event.spansMidnight && ' +1 Tag'}
    </>
  );
}

export function CalendarDashboard({
  selectedDoctor,
  events,
  plans,
}: CalendarDashboardProps) {
  const [defaultView] = useState<'monat' | 'liste'>(() =>
    window.innerWidth < 768 ? 'liste' : 'monat',
  );
  const [view, setView] = useUrlOption(
    'ansicht',
    ['monat', 'liste'] as const,
    defaultView,
  );
  const [periodParam, setPeriod] = useUrlParam('monat');
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(
    null,
  );

  const departmentOptions = useMemo(() => getDepartmentOptions(plans), [plans]);
  const [department, setDepartment] = useUrlOption<DepartmentType | 'all'>(
    'abteilung',
    departmentOptions.map(([value]) => value),
    'all',
  );

  const loadedPeriods = useMemo(
    () =>
      Array.from(new Set(plans.map((p) => toPeriod(p.year, p.month)))).sort(),
    [plans],
  );
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(periodParam ?? '')
    ? periodParam!
    : getDefaultPeriod(loadedPeriods);
  const selectablePeriods = loadedPeriods.includes(period)
    ? loadedPeriods
    : [...loadedPeriods, period].sort();
  const newestPeriod = loadedPeriods[loadedPeriods.length - 1];

  const monthEvents = useMemo(
    () =>
      events.filter(
        (ev) =>
          ev.date.startsWith(period) &&
          (department === 'all' || ev.department === department),
      ),
    [events, period, department],
  );

  const totalHours = monthEvents.reduce((sum, ev) => sum + ev.durationHours, 0);

  // Monday-first grid, padded with null to full weeks
  const calendarCells = useMemo(() => {
    const [year, month] = period.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const startOffset =
      (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
    const cells: Array<number | null> = [
      ...Array<null>(startOffset).fill(null),
      ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
    ];
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [period]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-1 -ml-2">
          <button
            type="button"
            onClick={() => setPeriod(shiftPeriod(period, -1))}
            aria-label="Vorheriger Monat"
            className={iconButton}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setPeriod(shiftPeriod(period, 1))}
            aria-label="Nächster Monat"
            className={iconButton}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <select
            aria-label="Monat"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-9 px-2 font-display text-2xl font-semibold bg-transparent rounded-lg hover:bg-slate-200/70"
          >
            {selectablePeriods.map((p) => (
              <option key={p} value={p} className="font-sans text-base">
                {formatPeriod(p)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 min-w-0">
          {departmentOptions.length > 2 && (
            <SegmentedControl
              label="Abteilung"
              options={departmentOptions}
              value={department}
              onChange={setDepartment}
            />
          )}
          <SegmentedControl
            label="Ansicht"
            options={VIEW_OPTIONS}
            value={view}
            onChange={setView}
          />
        </div>
      </div>

      {monthEvents.length === 0 ? (
        <section className={`${card} px-6 py-16 text-center`}>
          <h2 className="font-display text-lg font-semibold">
            Keine Dienste für {selectedDoctor} im {formatPeriod(period)}
            {department !== 'all' &&
              ` (${DEPARTMENT_SHORT_LABELS[department]})`}
          </h2>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateToTab('import')}
              className={events.length === 0 ? primaryButton : secondaryButton}
            >
              Dienstplan hochladen
            </button>
            {department !== 'all' ? (
              <button
                type="button"
                onClick={() => setDepartment('all')}
                className={secondaryButton}
              >
                Alle Abteilungen anzeigen
              </button>
            ) : (
              newestPeriod &&
              newestPeriod !== period && (
                <button
                  type="button"
                  onClick={() => setPeriod(newestPeriod)}
                  className={secondaryButton}
                >
                  {formatPeriod(newestPeriod)} anzeigen
                </button>
              )
            )}
          </div>
        </section>
      ) : view === 'monat' ? (
        <section className={`${card} overflow-hidden`}>
          <div className="overflow-x-auto scrollbar-none">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-7 text-sm text-slate-500">
                {WEEKDAYS_DE.map((day) => (
                  <div key={day} className="px-3 py-2">
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-px pt-px bg-slate-200">
                {calendarCells.map((day, idx) => (
                  <div
                    key={idx}
                    className={`min-h-24 min-w-0 p-1 lg:p-1.5 ${
                      day === null || idx % 7 >= 5 ? 'bg-slate-50' : 'bg-white'
                    }`}
                  >
                    {day !== null && (
                      <>
                        <p className="px-1.5 text-sm text-slate-500 tabular-nums">
                          {day}
                        </p>
                        <div className="mt-1 space-y-1">
                          {monthEvents
                            .filter((ev) => Number(ev.date.slice(8)) === day)
                            .map((ev) => (
                              <button
                                key={ev.uid}
                                type="button"
                                onClick={() => setSelectedEvent(ev)}
                                className={`block w-full px-1.5 lg:px-2 py-1 text-left text-xs rounded-md transition-colors ${getEventColors(ev)}`}
                              >
                                <span
                                  className={`block lg:text-sm font-semibold truncate ${
                                    ev.status === 'CANCELLED'
                                      ? 'line-through'
                                      : ''
                                  }`}
                                >
                                  {ev.code}
                                </span>
                                <span className="block tabular-nums">
                                  <EventTime event={ev} />
                                </span>
                                {formatSubArea(ev.subArea) && (
                                  <span className="block truncate">
                                    {formatSubArea(ev.subArea)}
                                  </span>
                                )}
                              </button>
                            ))}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className={`${card} overflow-hidden`}>
          <ul className="divide-y divide-slate-100 text-sm">
            {monthEvents.map((ev, idx) => {
              const isCancelled = ev.status === 'CANCELLED';
              const subArea = formatSubArea(ev.subArea);
              const repeatsDate = monthEvents[idx - 1]?.date === ev.date;
              return (
                <li key={ev.uid}>
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="w-full grid grid-cols-[4.75rem_minmax(0,1fr)_auto_1rem] sm:grid-cols-[5.5rem_10rem_minmax(0,1fr)_auto_1rem] items-center gap-x-3 sm:gap-x-4 px-4 sm:px-6 py-3 text-left hover:bg-slate-50 transition-colors"
                  >
                    <span className="col-start-1 row-start-1 tabular-nums whitespace-nowrap">
                      {!repeatsDate && formatShortDate(ev.date)}
                    </span>
                    <span className="col-start-2 row-start-2 sm:row-start-1 tabular-nums whitespace-nowrap text-slate-500 sm:text-slate-900">
                      <EventTime event={ev} />
                    </span>
                    <span className="col-start-2 col-span-2 row-start-1 sm:col-start-3 sm:col-span-1 sm:truncate">
                      <span
                        className={`font-semibold ${
                          isCancelled ? 'line-through text-slate-500' : ''
                        }`}
                      >
                        {ev.label}
                      </span>
                      {subArea && (
                        <span className="block sm:inline sm:ml-3 text-slate-500">
                          {subArea}
                        </span>
                      )}
                    </span>
                    <span className="col-start-2 row-start-3 sm:col-start-4 sm:row-start-1 tabular-nums whitespace-nowrap">
                      <ChangeStatus event={ev} />
                      {ev.durationHours > 0 && (
                        <span className="hidden sm:inline ml-4">
                          {formatHours(ev.durationHours)}
                        </span>
                      )}
                    </span>
                    <ChevronRight className="col-start-4 row-start-1 row-span-3 sm:col-start-5 sm:row-span-1 w-4 h-4 text-slate-400" />
                  </button>
                </li>
              );
            })}
          </ul>
          {totalHours > 0 && (
            <p className="px-4 sm:px-6 py-3 pr-12 sm:pr-14 border-t border-slate-200 text-sm font-semibold text-right tabular-nums">
              Gesamt {formatHours(totalHours)}
            </p>
          )}
        </section>
      )}

      {selectedEvent && (
        <EventDialog
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
        />
      )}
    </div>
  );
}
