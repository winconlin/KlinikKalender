import React, { useEffect, useState } from 'react';
import {
  Check,
  Moon,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  AppSettings,
  DayOverrideKey,
  DepartmentType,
  ShiftCategory,
  ShiftRule,
  WeekendTimeOverride,
} from '../types/schedule';
import {
  DEFAULT_SETTINGS,
  DEPARTMENT_LABELS,
} from '../data/defaultShiftRules';
import { calculateShiftDurationHours } from '../utils/shiftEngine';

interface SettingsViewProps {
  settings: AppSettings;
  onSaveSettings: (nextSettings: AppSettings) => Promise<void>;
}

const CATEGORY_OPTIONS: Array<{ value: ShiftCategory; label: string }> = [
  { value: 'frueh', label: 'Frühdienst / Tag' },
  { value: 'spaet', label: 'Spätdienst' },
  { value: 'nacht', label: 'Nacht- / 24h-Dienst' },
  { value: 'bereitschaft', label: 'Hintergrund / Rufdienst' },
  { value: 'visite', label: 'Visite' },
  { value: 'station', label: 'Stationsbesetzung' },
  { value: 'sonder', label: 'Sonderdienst / Fortbildung' },
  { value: 'frei', label: 'Urlaub / Frei' },
];

export function SettingsView({
  settings,
  onSaveSettings,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [activeDept, setActiveDept] = useState<DepartmentType>('intensiv');
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  // Add new shift code form state
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('08:00');
  const [newEnd, setNewEnd] = useState('16:30');
  const [newSpansMidnight, setNewSpansMidnight] = useState(false);
  const [newCategory, setNewCategory] = useState<ShiftCategory>('sonder');
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
    setIsDirty(false);
  }, [settings]);

  const updateRule = (id: string, patch: Partial<ShiftRule>) => {
    setDraft((prev) => ({
      ...prev,
      shiftRules: prev.shiftRules.map((r) =>
        r.id === id ? { ...r, ...patch } : r
      ),
    }));
    setIsDirty(true);
    setSaveFeedback(null);
  };

  const updateDayOverride = (
    id: string,
    day: DayOverrideKey,
    patch: Partial<WeekendTimeOverride>
  ) => {
    setDraft((prev) => ({
      ...prev,
      shiftRules: prev.shiftRules.map((r) => {
        if (r.id !== id) return r;
        const defaultsByDay: Record<DayOverrideKey, WeekendTimeOverride> = {
          fri: {
            enabled: false,
            startTime: r.startTime,
            endTime: '09:00',
            spansMidnight: r.spansMidnight,
          },
          sat: {
            enabled: false,
            startTime: '09:00',
            endTime: '08:30',
            spansMidnight: true,
          },
          sun: {
            enabled: false,
            startTime: '08:30',
            endTime: '08:00',
            spansMidnight: true,
          },
        };
        const current =
          r.dayOverrides?.[day] ??
          (day !== 'fri' && r.weekendOverride
            ? { ...r.weekendOverride }
            : defaultsByDay[day]);
        return {
          ...r,
          dayOverrides: {
            ...(r.dayOverrides ?? {}),
            [day]: { ...current, ...patch },
          },
        };
      }),
    }));
    setIsDirty(true);
    setSaveFeedback(null);
  };

  const handleDeleteRule = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      shiftRules: prev.shiftRules.filter((r) => r.id !== id),
    }));
    setIsDirty(true);
    setSaveFeedback(null);
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const codeClean = newCode.trim();
    const labelClean = newLabel.trim();
    if (!codeClean || !labelClean) {
      setAddError('Bitte Kürzel und Bezeichnung eingeben.');
      return;
    }
    const exists = draft.shiftRules.some(
      (r) =>
        r.department === activeDept &&
        r.code.toLowerCase() === codeClean.toLowerCase()
    );
    if (exists) {
      setAddError(`Das Kürzel "${codeClean}" existiert in dieser Abteilung bereits.`);
      return;
    }

    const colorByCategory: Record<ShiftCategory, string> = {
      frueh: '#0284C7',
      spaet: '#D97706',
      nacht: '#3730A3',
      bereitschaft: '#6D28D9',
      visite: '#0F766E',
      station: '#0F766E',
      sonder: '#0369A1',
      frei: '#64748B',
    };

    const created: ShiftRule = {
      id: `custom-${activeDept}-${Date.now()}`,
      code: codeClean,
      label: labelClean,
      department: activeDept,
      category: newCategory,
      startTime: newStart,
      endTime: newEnd,
      spansMidnight: newSpansMidnight,
      allDay: false,
      includeInCalendar: true,
      reminderMinutes: draft.defaultReminderMinutes,
      colorHex: colorByCategory[newCategory],
      location: DEPARTMENT_LABELS[activeDept],
    };

    setDraft((prev) => ({
      ...prev,
      shiftRules: [...prev.shiftRules, created],
    }));
    setNewCode('');
    setNewLabel('');
    setNewSpansMidnight(false);
    setIsDirty(true);
    setSaveFeedback(null);
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveFeedback(null);
    try {
      await onSaveSettings(draft);
      setIsDirty(false);
      setSaveFeedback('Alle Dienstzeiten und Einstellungen wurden dauerhaft gespeichert.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_SETTINGS);
    setIsDirty(true);
    setSaveFeedback(
      'Standardwerte geladen — klicken Sie auf „Einstellungen speichern“, um sie zu übernehmen.'
    );
  };

  const deptRules = draft.shiftRules.filter((r) => r.department === activeDept);

  return (
    <div className="space-y-6">
      {/* Sticky/Top Action Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Persistierende Dienstzeiten &amp; Kalenderregeln
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Legen Sie Start- und Endzeiten, Über-Mitternacht-Dienste (+1 Tag) und Wochenend-Abweichungen dauerhaft fest. Änderungen wirken sich sofort auf die Ansicht und alle .ics-Exporte aus.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Standardwerte
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {isSaving ? 'Speichere...' : 'Einstellungen speichern'}
          </button>
        </div>
      </section>

      {saveFeedback && (
        <div
          role="status"
          className="p-4 rounded-xl border border-teal-200 bg-teal-50 text-sm text-teal-900 flex items-center gap-2.5"
        >
          <Check className="w-4 h-4 text-teal-700 shrink-0" />
          <span>{saveFeedback}</span>
        </div>
      )}

      {isDirty && !saveFeedback && (
        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span>
            Sie haben ungespeicherte Änderungen an den Dienstzeiten.
          </span>
          <button
            type="button"
            onClick={handleSave}
            className="font-semibold underline hover:text-amber-950 whitespace-nowrap"
          >
            Jetzt speichern
          </button>
        </div>
      )}

      {/* Global Calendar Settings */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
          Allgemeine ICS-Kalendereinstellungen
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="setting-cal-name"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Kalendername in .ics
            </label>
            <input
              id="setting-cal-name"
              type="text"
              value={draft.calendarName}
              onChange={(e) => {
                setDraft((p) => ({ ...p, calendarName: e.target.value }));
                setIsDirty(true);
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="setting-reminder"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Standard-Erinnerung (Min. vorher)
            </label>
            <input
              id="setting-reminder"
              type="number"
              min={0}
              max={1440}
              value={draft.defaultReminderMinutes}
              onChange={(e) => {
                setDraft((p) => ({
                  ...p,
                  defaultReminderMinutes: Math.max(0, Number(e.target.value) || 0),
                }));
                setIsDirty(true);
              }}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900"
            />
          </div>

          <div className="flex flex-col justify-center gap-2.5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={draft.includeDepartmentPrefix}
                onChange={(e) => {
                  setDraft((p) => ({
                    ...p,
                    includeDepartmentPrefix: e.target.checked,
                  }));
                  setIsDirty(true);
                }}
                className="rounded border-slate-300 text-teal-700"
              />
              Abteilungskürzel im Terminnamen (z. B. „ITS: Nachtdienst Ost“)
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={draft.includeCancelledInIcs}
                onChange={(e) => {
                  setDraft((p) => ({
                    ...p,
                    includeCancelledInIcs: e.target.checked,
                  }));
                  setIsDirty(true);
                }}
                className="rounded border-slate-300 text-teal-700"
              />
              Entfallene Dienste als STATUS:CANCELLED in .ics mitsenden
            </label>
          </div>
        </div>
      </section>

      {/* Department Tabs & Shift Rules Editor */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Abteilung für Dienstzeiten wählen"
            className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
          >
            {(
              [
                ['intensiv', 'Intensivstation (ITS)'],
                ['kardiologie_dienst', 'Kardiologie Dienstplan'],
                ['kardiologie_station', 'Kardiologie Station'],
              ] as const
            ).map(([dept, label]) => (
              <button
                key={dept}
                role="tab"
                aria-selected={activeDept === dept}
                type="button"
                onClick={() => setActiveDept(dept)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeDept === dept
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {deptRules.length} konfigurierte Dienstarten
          </p>
        </div>

        {/* Rules List */}
        <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
          {deptRules.map((rule) => {
            const duration = calculateShiftDurationHours(
              rule.startTime,
              rule.endTime,
              rule.spansMidnight,
              rule.allDay
            );
            const dayConfigs: Array<{
              key: DayOverrideKey;
              label: string;
              cfg?: WeekendTimeOverride;
            }> = [
              { key: 'fri', label: 'Fr', cfg: rule.dayOverrides?.fri },
              {
                key: 'sat',
                label: 'Sa',
                cfg: rule.dayOverrides?.sat ?? rule.weekendOverride,
              },
              {
                key: 'sun',
                label: 'So',
                cfg: rule.dayOverrides?.sun ?? rule.weekendOverride,
              },
            ];

            return (
              <div
                key={rule.id}
                data-testid={`shift-rule-${rule.code}`}
                className="p-4 space-y-3"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                  {/* Code & Label */}
                  <div className="lg:col-span-4 flex items-center gap-2.5 min-w-0">
                    <span
                      className="font-mono text-xs font-semibold px-2 py-1 rounded bg-slate-100 min-w-[74px] text-center shrink-0"
                      style={{ color: rule.colorHex }}
                    >
                      {rule.code}
                    </span>
                    <input
                      type="text"
                      aria-label={`Bezeichnung für ${rule.code}`}
                      value={rule.label}
                      onChange={(e) =>
                        updateRule(rule.id, { label: e.target.value })
                      }
                      className="w-full min-w-0 px-2.5 py-1.5 text-sm font-medium bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  {/* Times — single horizontal row on desktop */}
                  <div className="lg:col-span-5 flex flex-wrap lg:flex-nowrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 shrink-0 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={rule.allDay}
                        onChange={(e) =>
                          updateRule(rule.id, {
                            allDay: e.target.checked,
                            spansMidnight: e.target.checked
                              ? false
                              : rule.spansMidnight,
                          })
                        }
                        className="rounded border-slate-300 text-teal-700"
                      />
                      Ganztägig
                    </label>

                    {!rule.allDay && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="time"
                          aria-label={`Startzeit ${rule.code}`}
                          value={rule.startTime}
                          onChange={(e) =>
                            updateRule(rule.id, { startTime: e.target.value })
                          }
                          className="px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                        />
                        <span className="text-slate-400 text-xs">–</span>
                        <input
                          type="time"
                          aria-label={`Endzeit ${rule.code}`}
                          value={rule.endTime}
                          onChange={(e) =>
                            updateRule(rule.id, { endTime: e.target.value })
                          }
                          className="px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                        />
                      </div>
                    )}
                  </div>

                  {/* Overnight + Calendar Include + Delete */}
                  <div className="lg:col-span-3 flex flex-wrap lg:flex-nowrap items-center justify-between lg:justify-end gap-2.5">
                    {!rule.allDay && (
                      <label className="inline-flex items-center gap-1 text-xs font-medium text-indigo-800 whitespace-nowrap shrink-0">
                        <input
                          type="checkbox"
                          aria-label={`Über Mitternacht für ${rule.code}`}
                          checked={rule.spansMidnight}
                          onChange={(e) =>
                            updateRule(rule.id, {
                              spansMidnight: e.target.checked,
                            })
                          }
                          className="rounded border-slate-300 text-indigo-700"
                        />
                        <Moon className="w-3.5 h-3.5 text-indigo-600" />
                        +1T
                      </label>
                    )}

                    <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                      {rule.allDay ? '24h' : `${duration} h`}
                    </span>

                    <label className="inline-flex items-center gap-1 text-xs text-slate-700 whitespace-nowrap shrink-0">
                      <input
                        type="checkbox"
                        checked={rule.includeInCalendar}
                        onChange={(e) =>
                          updateRule(rule.id, {
                            includeInCalendar: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-teal-700"
                      />
                      .ics
                    </label>

                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      aria-label={`Regel ${rule.code} löschen`}
                      className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Secondary Row: Location + Reminder + Optional Weekend Override */}
                {!rule.allDay && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <span>Ort:</span>
                      <input
                        type="text"
                        aria-label={`Ort für ${rule.code}`}
                        value={rule.location}
                        onChange={(e) =>
                          updateRule(rule.id, { location: e.target.value })
                        }
                        className="px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md w-64 sm:w-72 text-slate-800"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span>Erinnerung:</span>
                      <input
                        type="number"
                        min={0}
                        max={1440}
                        aria-label={`Erinnerung Minuten für ${rule.code}`}
                        value={rule.reminderMinutes}
                        onChange={(e) =>
                          updateRule(rule.id, {
                            reminderMinutes: Math.max(
                              0,
                              Number(e.target.value) || 0
                            ),
                          })
                        }
                        className="px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md w-16 text-slate-800"
                      />
                      <span>Min.</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-slate-500">Abweichende Tage:</span>
                      {dayConfigs.map(({ key, label, cfg }) => (
                        <label
                          key={key}
                          className="inline-flex items-center gap-1 text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(cfg?.enabled)}
                            onChange={(e) =>
                              updateDayOverride(rule.id, key, {
                                enabled: e.target.checked,
                              })
                            }
                            className="rounded border-slate-300 text-teal-700"
                          />
                          {label}
                        </label>
                      ))}
                    </div>

                    {dayConfigs.some((d) => d.cfg?.enabled) && (
                      <div className="w-full flex flex-wrap gap-2 pt-1">
                        {dayConfigs
                          .filter((d) => d.cfg?.enabled)
                          .map(({ key, label, cfg }) => {
                            const activeCfg = cfg!;
                            const ovDur = calculateShiftDurationHours(
                              activeCfg.startTime,
                              activeCfg.endTime,
                              activeCfg.spansMidnight,
                              false
                            );
                            return (
                              <div
                                key={key}
                                className="flex flex-wrap items-center gap-2 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200"
                              >
                                <span className="font-semibold text-slate-800 w-5">
                                  {label}:
                                </span>
                                <input
                                  type="time"
                                  aria-label={`${label}-Startzeit ${rule.code}`}
                                  value={activeCfg.startTime}
                                  onChange={(e) =>
                                    updateDayOverride(rule.id, key, {
                                      startTime: e.target.value,
                                    })
                                  }
                                  className="px-1.5 py-0.5 font-mono text-xs bg-white border border-slate-200 rounded"
                                />
                                <span>–</span>
                                <input
                                  type="time"
                                  aria-label={`${label}-Endzeit ${rule.code}`}
                                  value={activeCfg.endTime}
                                  onChange={(e) =>
                                    updateDayOverride(rule.id, key, {
                                      endTime: e.target.value,
                                    })
                                  }
                                  className="px-1.5 py-0.5 font-mono text-xs bg-white border border-slate-200 rounded"
                                />
                                <label className="inline-flex items-center gap-1 text-indigo-800 whitespace-nowrap">
                                  <input
                                    type="checkbox"
                                    checked={activeCfg.spansMidnight}
                                    onChange={(e) =>
                                      updateDayOverride(rule.id, key, {
                                        spansMidnight: e.target.checked,
                                      })
                                    }
                                    className="rounded border-slate-300 text-indigo-700"
                                  />
                                  +1T ({ovDur} h)
                                </label>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Custom Shift Code Form */}
        <form
          onSubmit={handleAddRule}
          className="pt-4 border-t border-slate-200 space-y-3"
        >
          <h4 className="font-display text-sm font-semibold text-slate-900">
            Eigenes Dienstkürzel hinzufügen ({DEPARTMENT_LABELS[activeDept]})
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label
                htmlFor="new-shift-code"
                className="block text-xs text-slate-600 mb-1"
              >
                Kürzel
              </label>
              <input
                id="new-shift-code"
                type="text"
                placeholder="z. B. ND24"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="new-shift-label"
                className="block text-xs text-slate-600 mb-1"
              >
                Kalender-Bezeichnung
              </label>
              <input
                id="new-shift-label"
                type="text"
                placeholder="z. B. 24h-Bereitschaftsdienst"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="new-shift-cat"
                className="block text-xs text-slate-600 mb-1"
              >
                Kategorie
              </label>
              <select
                id="new-shift-cat"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ShiftCategory)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex-1">
                <label
                  htmlFor="new-shift-start"
                  className="block text-xs text-slate-600 mb-1"
                >
                  Start
                </label>
                <input
                  id="new-shift-start"
                  type="time"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="w-full px-2 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex-1">
                <label
                  htmlFor="new-shift-end"
                  className="block text-xs text-slate-600 mb-1"
                >
                  Ende
                </label>
                <input
                  id="new-shift-end"
                  type="time"
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="w-full px-2 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-indigo-800 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={newSpansMidnight}
                  onChange={(e) => setNewSpansMidnight(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-700"
                />
                +1 Tag
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Hinzufügen
              </button>
            </div>
          </div>

          {addError && (
            <p role="alert" className="text-xs text-red-700">
              {addError}
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
