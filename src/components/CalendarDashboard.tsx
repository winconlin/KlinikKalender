import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  List,
  Calendar as CalendarIcon,
  Moon,
  X,
} from 'lucide-react';
import {
  CalendarEvent,
  DepartmentType,
  SchedulePlan,
} from '../types/schedule';
import {
  DEPARTMENT_SHORT_LABELS,
  MONTH_NAMES_DE,
} from '../data/defaultShiftRules';
import {
  buildGoogleCalendarQuickLink,
  buildOutlookWebDeepLink,
} from '../utils/shiftEngine';

interface CalendarDashboardProps {
  selectedDoctor: string;
  events: CalendarEvent[];
  plans: SchedulePlan[];
  changesForDoctorCount: number;
  activeYear: number;
  activeMonth: number;
  onChangeMonth: (year: number, month: number) => void;
  departmentFilter: DepartmentType | 'all';
  onChangeDepartmentFilter: (dept: DepartmentType | 'all') => void;
  onDownloadIcs: (mode: 'full' | 'delta') => void;
  onNavigateImport: () => void;
}

const WEEKDAYS_DE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

function formatGermanDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  const dateObj = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const wd = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][dateObj.getUTCDay()];
  return `${wd}, ${d}.${m}.${y}`;
}

export function CalendarDashboard({
  selectedDoctor,
  events,
  plans,
  changesForDoctorCount,
  activeYear,
  activeMonth,
  onChangeMonth,
  departmentFilter,
  onChangeDepartmentFilter,
  onDownloadIcs,
  onNavigateImport,
}: CalendarDashboardProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'grid'
  );
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);

  const monthPrefix = `${activeYear}-${String(activeMonth).padStart(2, '0')}`;

  const monthEvents = useMemo(
    () =>
      events.filter(
        (ev) => ev.status === 'CONFIRMED' && ev.date.startsWith(monthPrefix)
      ),
    [events, monthPrefix]
  );

  const cancelledMonthEvents = useMemo(
    () =>
      events.filter(
        (ev) => ev.status === 'CANCELLED' && ev.date.startsWith(monthPrefix)
      ),
    [events, monthPrefix]
  );

  // Distinct available year-month periods across loaded plans for fast jumping
  const availablePeriods = useMemo(() => {
    const map = new Map<string, { year: number; month: number; label: string }>();
    for (const p of plans) {
      const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
      if (!map.has(key)) {
        map.set(key, {
          year: p.year,
          month: p.month,
          label: `${MONTH_NAMES_DE[p.month - 1]?.slice(0, 3) ?? p.month} ${p.year}`,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      `${a.year}-${String(a.month).padStart(2, '0')}`.localeCompare(
        `${b.year}-${String(b.month).padStart(2, '0')}`
      )
    );
  }, [plans]);

  const kpis = useMemo(() => {
    const totalShifts = monthEvents.filter((e) => e.category !== 'frei').length;
    const totalHours = monthEvents.reduce((sum, e) => sum + e.durationHours, 0);
    const overnightCount = monthEvents.filter((e) => e.spansMidnight).length;
    return {
      totalShifts,
      totalHours: Math.round(totalHours * 10) / 10,
      overnightCount,
    };
  }, [monthEvents]);

  // Build calendar grid cells (Monday-first)
  const calendarCells = useMemo(() => {
    const firstDayUtc = new Date(Date.UTC(activeYear, activeMonth - 1, 1));
    const daysInMonth = new Date(Date.UTC(activeYear, activeMonth, 0)).getUTCDate();
    // Convert JS Sunday=0..Saturday=6 to Monday=0..Sunday=6
    const startOffset = (firstDayUtc.getUTCDay() + 6) % 7;

    const eventsByDate = new Map<string, CalendarEvent[]>();
    for (const ev of [...monthEvents, ...cancelledMonthEvents]) {
      const arr = eventsByDate.get(ev.date) ?? [];
      arr.push(ev);
      eventsByDate.set(ev.date, arr);
    }

    const cells: Array<{
      date: string | null;
      dayNum: number | null;
      isWeekend: boolean;
      dayEvents: CalendarEvent[];
    }> = [];

    for (let i = 0; i < startOffset; i++) {
      cells.push({ date: null, dayNum: null, isWeekend: false, dayEvents: [] });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateIso = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const colIndex = (startOffset + day - 1) % 7;
      cells.push({
        date: dateIso,
        dayNum: day,
        isWeekend: colIndex >= 5,
        dayEvents: eventsByDate.get(dateIso) ?? [],
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ date: null, dayNum: null, isWeekend: false, dayEvents: [] });
    }
    return cells;
  }, [activeYear, activeMonth, monthPrefix, monthEvents, cancelledMonthEvents]);

  const handleStepMonth = (delta: number) => {
    let m = activeMonth + delta;
    let y = activeYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    onChangeMonth(y, m);
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section
        aria-label="Monatsübersicht Kennzahlen"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">
            Dienste im {MONTH_NAMES_DE[activeMonth - 1]}
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {kpis.totalShifts}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Aktive Einträge für {selectedDoctor}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Geplante Arbeitszeit</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {kpis.totalHours.toLocaleString('de-DE')} h
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Gemäß hinterlegter Dienstzeiten
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">
            Nacht- &amp; 24h-Dienste
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {kpis.overnightCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Über Mitternacht (+1 Folgetag)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">
            Erkannte Änderungen
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {changesForDoctorCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Automatische Versionsprüfung
          </p>
        </div>
      </section>

      {/* Toolbar: Month navigation + Quick period selector + Department filter + View switch */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleStepMonth(-1)}
              aria-label="Vorheriger Monat"
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="font-display text-lg font-semibold text-slate-900 min-w-[165px] text-center tabular-nums">
              {MONTH_NAMES_DE[activeMonth - 1]} {activeYear}
            </h2>
            <button
              type="button"
              onClick={() => handleStepMonth(1)}
              aria-label="Nächster Monat"
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {availablePeriods.length > 0 && (
              <div className="hidden md:flex items-center gap-1 ml-3 pl-3 border-l border-slate-200">
                {availablePeriods.map((period) => {
                  const active =
                    period.year === activeYear && period.month === activeMonth;
                  return (
                    <button
                      key={`${period.year}-${period.month}`}
                      type="button"
                      onClick={() => onChangeMonth(period.year, period.month)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      {period.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Department Filter */}
            <div
              role="group"
              aria-label="Abteilung filtern"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              {(
                [
                  ['all', 'Alle'],
                  ['intensiv', 'ITS'],
                  ['kardiologie_dienst', 'MED I Dienst'],
                  ['kardiologie_station', 'MED I Station'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onChangeDepartmentFilter(value)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    departmentFilter === value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Grid vs List switch */}
            <div
              role="group"
              aria-label="Ansicht wählen"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                Monat
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                Liste
              </button>
            </div>
          </div>
        </div>

        {/* Mobile quick-jump periods */}
        {availablePeriods.length > 0 && (
          <div className="flex md:hidden items-center gap-1.5 overflow-x-auto pb-1">
            {availablePeriods.map((period) => {
              const active =
                period.year === activeYear && period.month === activeMonth;
              return (
                <button
                  key={`m-${period.year}-${period.month}`}
                  type="button"
                  onClick={() => onChangeMonth(period.year, period.month)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {period.label}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Empty state if selected doctor has no events in this month */}
      {monthEvents.length === 0 && cancelledMonthEvents.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Keine Dienste für {selectedDoctor} im {MONTH_NAMES_DE[activeMonth - 1]}{' '}
            {activeYear}
          </h3>
          <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
            Für diesen Zeitraum und Abteilungsfilter liegen aktuell keine Dienste vor.
            Wählen Sie oben einen anderen Monat oder laden Sie einen neuen Dienstplan hoch.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onNavigateImport}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              Dienstplan importieren
            </button>
            {availablePeriods.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onChangeMonth(
                    availablePeriods[availablePeriods.length - 1].year,
                    availablePeriods[availablePeriods.length - 1].month
                  )
                }
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Zum nächsten geladenen Monat
              </button>
            )}
          </div>
        </section>
      ) : viewMode === 'grid' ? (
        /* Monthly Calendar Grid */
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
          <div className="min-w-[680px]">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
            {WEEKDAYS_DE.map((day, idx) => (
              <div
                key={day}
                className={`py-2.5 px-3 text-xs font-semibold text-center ${
                  idx >= 5 ? 'text-slate-500' : 'text-slate-700'
                }`}
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
            {calendarCells.map((cell, idx) => (
              <div
                key={cell.date ?? `empty-${idx}`}
                className={`min-h-[110px] p-2 transition-colors ${
                  cell.date === null
                    ? 'bg-slate-50/60'
                    : cell.isWeekend
                    ? 'bg-slate-50/70'
                    : 'bg-white'
                }`}
              >
                {cell.dayNum !== null && (
                  <>
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className={`font-mono text-xs tabular-nums font-medium ${
                          cell.isWeekend ? 'text-slate-500' : 'text-slate-700'
                        }`}
                      >
                        {String(cell.dayNum).padStart(2, '0')}.
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {cell.dayEvents.map((ev) => {
                        const isCancelled = ev.status === 'CANCELLED';
                        const isSelected = selectedEvent?.uid === ev.uid;
                        return (
                          <button
                            key={ev.uid}
                            type="button"
                            onClick={() => setSelectedEvent(ev)}
                            className={`w-full text-left px-2 py-1.5 rounded-md border text-xs transition-colors ${
                              isCancelled
                                ? 'bg-red-50/70 border-red-200 text-red-700 line-through'
                                : isSelected
                                ? 'bg-teal-50 border-teal-600 text-slate-900'
                                : 'bg-slate-50/80 border-slate-200 hover:border-slate-300 hover:bg-slate-100/70 text-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className="font-semibold truncate"
                                style={{
                                  color: isCancelled ? '#b91c1c' : ev.colorHex,
                                }}
                              >
                                {ev.code}
                              </span>
                              {ev.spansMidnight && !isCancelled && (
                                <span
                                  title="Über Mitternacht (+1 Tag)"
                                  className="font-mono text-[10px] text-indigo-700 shrink-0 tabular-nums"
                                >
                                  +1T
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-600 truncate mt-0.5 font-mono tabular-nums">
                              {ev.allDay
                                ? 'Ganztägig'
                                : `${ev.startTime}–${ev.endTime}`}
                            </p>
                            {ev.subArea && (
                              <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                {ev.subArea.replace(/\s*·\s*KW\s*\d+/i, '')}
                              </p>
                            )}
                          </button>
                        );
                      })}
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
        /* Chronological High-Density Shift Table */
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Datum</th>
                  <th className="py-3 px-4">Dienst &amp; Bezeichnung</th>
                  <th className="py-3 px-4">Abteilung</th>
                  <th className="py-3 px-4">Zeitraum</th>
                  <th className="py-3 px-4 text-right">Dauer</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {[...monthEvents, ...cancelledMonthEvents].map((ev) => {
                  const isCancelled = ev.status === 'CANCELLED';
                  return (
                    <tr
                      key={ev.uid}
                      onClick={() => setSelectedEvent(ev)}
                      className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                        isCancelled ? 'bg-red-50/40 text-slate-400' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatGermanDate(ev.date)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          <span
                            className="font-mono text-xs font-semibold mr-2"
                            style={{ color: isCancelled ? '#dc2626' : ev.colorHex }}
                          >
                            {ev.code}
                          </span>
                          <span className={isCancelled ? 'line-through' : ''}>
                            {ev.label}
                          </span>
                        </div>
                        {ev.subArea && (
                          <p className="text-xs text-slate-500 mt-0.5">
                            {ev.subArea}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {DEPARTMENT_SHORT_LABELS[ev.department]}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {ev.allDay ? (
                          'Ganztägig'
                        ) : (
                          <span>
                            {ev.startTime} – {ev.endTime}
                            {ev.spansMidnight && (
                              <span className="ml-1.5 text-indigo-700 font-medium">
                                (+1 Tag, bis {ev.endDate.slice(8, 10)}.{ev.endDate.slice(5, 7)}.)
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 text-right tabular-nums whitespace-nowrap">
                        {ev.allDay ? '—' : `${ev.durationHours.toLocaleString('de-DE')} h`}
                      </td>
                      <td className="py-3 px-4 text-xs text-right whitespace-nowrap">
                        {isCancelled ? (
                          <span className="text-red-700 font-medium">Entfallen</span>
                        ) : ev.recentChange === 'modified' ? (
                          <span className="text-amber-700 font-medium">Geändert</span>
                        ) : ev.recentChange === 'added' ? (
                          <span className="text-teal-700 font-medium">Neu</span>
                        ) : (
                          <span className="text-slate-500">Bestätigt</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Selected Shift Inspector Panel */}
      {selectedEvent && (
        <section
          aria-label="Dienstdetails"
          className="bg-white border border-slate-200 rounded-xl p-5"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">
                {selectedEvent.departmentLabel} · {formatGermanDate(selectedEvent.date)} · SEQ {selectedEvent.sequence}
              </p>
              <h3 className="mt-1 font-display text-base font-semibold text-slate-900">
                {selectedEvent.summary}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedEvent(null)}
              aria-label="Details schließen"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-sm">
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-500">Zeitraum</p>
                <p className="font-mono text-xs font-medium text-slate-900 tabular-nums mt-0.5">
                  {selectedEvent.allDay
                    ? `${formatGermanDate(selectedEvent.date)} (Ganztägig)`
                    : `${formatGermanDate(selectedEvent.date)}, ${selectedEvent.startTime} bis ${formatGermanDate(selectedEvent.endDate)}, ${selectedEvent.endTime}`}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Moon className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-500">Typ &amp; Dauer</p>
                <p className="text-xs font-medium text-slate-900 mt-0.5 tabular-nums">
                  {selectedEvent.spansMidnight
                    ? `Über Mitternacht (2 Tage · ${selectedEvent.durationHours} h)`
                    : selectedEvent.allDay
                    ? 'Ganztägiger Eintrag'
                    : `Tagdienst (${selectedEvent.durationHours} h)`}
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs text-slate-500">Ort / Hinweis</p>
              <p className="text-xs font-medium text-slate-900 mt-0.5">
                {selectedEvent.location || '—'}
                {selectedEvent.subArea ? ` · ${selectedEvent.subArea}` : ''}
              </p>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-[11px] text-slate-400 truncate max-w-md">
              UID: {selectedEvent.uid}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onDownloadIcs('full')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Als .ics exportieren
              </button>
              <a
                href={buildOutlookWebDeepLink(selectedEvent)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Outlook Web
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={buildGoogleCalendarQuickLink(selectedEvent)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Einzeltermin Google
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
