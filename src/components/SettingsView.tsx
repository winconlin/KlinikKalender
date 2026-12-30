import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  AppSettings,
  DayOverrideKey,
  DepartmentType,
  ShiftRule,
} from '../types/schedule';
import {
  DEFAULT_SETTINGS,
  DEPARTMENT_SHORT_LABELS,
} from '../data/defaultShiftRules';
import { useUrlOption } from '../utils/urlState';
import {
  Checkbox,
  DAY_LABELS,
  ShiftRuleFields,
  getDayOverride,
} from './ShiftRuleFields';
import {
  SegmentedControl,
  card,
  fieldInput,
  fieldLabel,
  primaryButton,
  secondaryButton,
  textButton,
} from './ui';

interface SettingsViewProps {
  settings: AppSettings;
  onSaveSettings: (nextSettings: AppSettings) => Promise<void>;
}

const DEPARTMENT_IDS = Object.keys(DEPARTMENT_SHORT_LABELS) as DepartmentType[];
const DEPARTMENT_OPTIONS = DEPARTMENT_IDS.map(
  (dept) => [dept, DEPARTMENT_SHORT_LABELS[dept]] as const,
);

function describeExceptions(rule: ShiftRule): string {
  if (!rule.includeInCalendar) return 'Nicht im Kalender';
  if (rule.allDay) return '';
  const days = (Object.keys(DAY_LABELS) as DayOverrideKey[])
    .filter((day) => getDayOverride(rule, day)?.enabled)
    .map((day) => DAY_LABELS[day].slice(0, 2));
  return days.length > 0 ? `Andere Zeiten ${days.join(', ')}` : '';
}

export function SettingsView({ settings, onSaveSettings }: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [department, setDepartment] = useUrlOption(
    'abteilung',
    DEPARTMENT_IDS,
    'intensiv',
  );
  const [openRuleId, setOpenRuleId] = useState<string | null>(null);
  const [newRule, setNewRule] = useState<ShiftRule | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
    setIsDirty(false);
  }, [settings]);

  const patchDraft = (patch: Partial<AppSettings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setIsDirty(true);
  };

  const patchRule = (id: string, patch: Partial<ShiftRule>) => {
    patchDraft({
      shiftRules: draft.shiftRules.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  };

  const closeNewRule = () => {
    setNewRule(null);
    setAddError(null);
  };

  const handleStartNewRule = () => {
    setOpenRuleId(null);
    setNewRule({
      id: `custom-${department}-${Date.now()}`,
      code: '',
      label: '',
      department,
      category: 'sonder',
      startTime: '08:00',
      endTime: '16:30',
      spansMidnight: false,
      allDay: false,
      includeInCalendar: true,
      reminderMinutes: draft.defaultReminderMinutes,
      location: '',
    });
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRule) return;
    const code = newRule.code.trim();
    const exists = draft.shiftRules.some(
      (r) =>
        r.department === department &&
        r.code.toLowerCase() === code.toLowerCase(),
    );
    if (exists) {
      setAddError(`Das Kürzel „${code}“ gibt es bereits.`);
      return;
    }
    patchDraft({
      shiftRules: [
        ...draft.shiftRules,
        {
          ...newRule,
          code,
          label: newRule.label.trim(),
          // All-day shift types are absences such as vacation or training
          category: newRule.allDay ? 'frei' : 'sonder',
        },
      ],
    });
    closeNewRule();
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSaveSettings(draft);
      setIsDirty(false);
    } finally {
      setIsSaving(false);
    }
  };

  const rules = draft.shiftRules.filter((r) => r.department === department);

  return (
    <div className="space-y-8 pb-20">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            label="Abteilung"
            options={DEPARTMENT_OPTIONS}
            value={department}
            onChange={(next) => {
              setDepartment(next);
              setOpenRuleId(null);
              closeNewRule();
            }}
          />
          <button
            type="button"
            disabled={newRule !== null}
            onClick={handleStartNewRule}
            className={secondaryButton}
          >
            Dienstart hinzufügen
          </button>
        </div>

        {newRule && (
          <form onSubmit={handleAddRule} className={`${card} p-6 space-y-4`}>
            <h2 className="font-display text-lg font-semibold">
              Neue Dienstart in {DEPARTMENT_SHORT_LABELS[department]}
            </h2>
            <div>
              <label htmlFor="new-rule-code" className={fieldLabel}>
                Kürzel im Dienstplan
              </label>
              <input
                id="new-rule-code"
                type="text"
                required
                autoFocus
                value={newRule.code}
                onChange={(e) => {
                  setNewRule({ ...newRule, code: e.target.value });
                  setAddError(null);
                }}
                className={`w-36 ${fieldInput}`}
              />
              {addError && (
                <p role="alert" className="mt-1.5 text-sm text-red-700">
                  {addError}
                </p>
              )}
            </div>
            <ShiftRuleFields
              rule={newRule}
              onChange={(patch) => setNewRule({ ...newRule, ...patch })}
            />
            <div className="flex gap-2">
              <button type="submit" className={secondaryButton}>
                Dienstart hinzufügen
              </button>
              <button
                type="button"
                onClick={closeNewRule}
                className={secondaryButton}
              >
                Abbrechen
              </button>
            </div>
          </form>
        )}

        <ul className={`${card} divide-y divide-slate-100 overflow-hidden`}>
          {rules.map((rule) => {
            const isOpen = openRuleId === rule.id;
            return (
              <li key={rule.id} data-testid={`shift-rule-${rule.code}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenRuleId(isOpen ? null : rule.id)}
                  className="w-full grid grid-cols-[5.5rem_minmax(0,1fr)_1rem] sm:grid-cols-[6rem_minmax(0,1fr)_9rem_10.5rem_1rem] xl:grid-cols-[8rem_16rem_10rem_minmax(0,1fr)_1rem] items-center gap-x-4 px-4 sm:px-6 py-3 text-sm text-left hover:bg-slate-50 transition-colors"
                >
                  <span className="col-start-1 row-start-1 font-semibold truncate">
                    {rule.code}
                  </span>
                  <span className="col-start-2 row-start-1 truncate">
                    {rule.label}
                  </span>
                  <span className="col-start-2 row-start-2 sm:col-start-3 sm:row-start-1 tabular-nums whitespace-nowrap text-slate-500 sm:text-slate-900">
                    {rule.allDay
                      ? 'Ganztägig'
                      : `${rule.startTime}–${rule.endTime}${
                          rule.spansMidnight ? ' +1 Tag' : ''
                        }`}
                  </span>
                  <span className="col-start-2 row-start-3 sm:col-start-4 sm:row-start-1 text-slate-500 sm:truncate">
                    {describeExceptions(rule)}
                  </span>
                  <ChevronDown
                    className={`col-start-3 row-start-1 sm:col-start-5 w-4 h-4 text-slate-400 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 sm:pl-34 xl:pl-42 sm:pr-6 pt-2 pb-6 space-y-4">
                    <ShiftRuleFields
                      rule={rule}
                      onChange={(patch) => patchRule(rule.id, patch)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenRuleId(null);
                        patchDraft({
                          shiftRules: draft.shiftRules.filter(
                            (r) => r.id !== rule.id,
                          ),
                        });
                      }}
                      className={secondaryButton}
                    >
                      Dienstart löschen
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="font-display text-lg font-semibold">Für alle Dienste</h2>
        <div className={`mt-3 p-6 space-y-4 ${card}`}>
          <div className="flex flex-wrap gap-4">
            <div className="w-full sm:w-72">
              <label htmlFor="setting-calendar-name" className={fieldLabel}>
                Name des Kalenders
              </label>
              <input
                id="setting-calendar-name"
                type="text"
                value={draft.calendarName}
                onChange={(e) => patchDraft({ calendarName: e.target.value })}
                className={`w-full ${fieldInput}`}
              />
            </div>
            <div>
              <label htmlFor="setting-reminder" className={fieldLabel}>
                Erinnerung für neue Dienstarten (Minuten vorher)
              </label>
              <input
                id="setting-reminder"
                type="number"
                min={0}
                max={1440}
                value={draft.defaultReminderMinutes}
                onChange={(e) =>
                  patchDraft({
                    defaultReminderMinutes: Math.max(
                      0,
                      Number(e.target.value) || 0,
                    ),
                  })
                }
                className={`w-24 tabular-nums ${fieldInput}`}
              />
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 sm:gap-0">
            <Checkbox
              label="Abteilung vor die Bezeichnung setzen, z. B. „ITS: Nachtdienst Ost“"
              checked={draft.includeDepartmentPrefix}
              onChange={(includeDepartmentPrefix) =>
                patchDraft({ includeDepartmentPrefix })
              }
            />
            <Checkbox
              label="Entfallene Dienste im Kalender als abgesagt eintragen"
              checked={draft.includeCancelledInIcs}
              onChange={(includeCancelledInIcs) =>
                patchDraft({ includeCancelledInIcs })
              }
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setDraft(DEFAULT_SETTINGS);
            setIsDirty(true);
          }}
          className={`mt-4 ${textButton}`}
        >
          Alle Dienstzeiten auf Standardwerte zurücksetzen
        </button>
      </section>

      {isDirty && (
        <div className="fixed inset-x-0 bottom-0 lg:left-56 z-20 bg-white border-t border-slate-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(settings);
                setIsDirty(false);
              }}
              className={secondaryButton}
            >
              Verwerfen
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className={primaryButton}
            >
              Dienstzeiten speichern
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
