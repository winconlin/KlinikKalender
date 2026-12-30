import React from 'react';
import {
  DayOverrideKey,
  ShiftRule,
  WeekendTimeOverride,
} from '../types/schedule';
import { calculateShiftDurationHours } from '../utils/shiftEngine';
import { formatHours } from '../utils/format';
import { fieldInput, fieldLabel } from './ui';

export const DAY_LABELS: Record<DayOverrideKey, string> = {
  fri: 'Freitag',
  sat: 'Samstag',
  sun: 'Sonntag',
};
const DAY_KEYS = Object.keys(DAY_LABELS) as DayOverrideKey[];

/** Older settings store one shared weekend override instead of one per day. */
export function getDayOverride(
  rule: ShiftRule,
  day: DayOverrideKey,
): WeekendTimeOverride | undefined {
  return (
    rule.dayOverrides?.[day] ??
    (day === 'fri' ? undefined : rule.weekendOverride)
  );
}

function getInitialDayOverride(
  rule: ShiftRule,
  day: DayOverrideKey,
): WeekendTimeOverride {
  const defaults: Record<DayOverrideKey, WeekendTimeOverride> = {
    fri: {
      enabled: false,
      startTime: rule.startTime,
      endTime: '09:00',
      spansMidnight: rule.spansMidnight,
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
  return defaults[day];
}

interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Checkbox({ label, checked, onChange }: CheckboxProps) {
  return (
    <label className="inline-flex items-center gap-2 min-h-9 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 shrink-0 accent-teal-700"
      />
      {label}
    </label>
  );
}

interface TimeRangeProps {
  name: string;
  value: Pick<WeekendTimeOverride, 'startTime' | 'endTime' | 'spansMidnight'>;
  onChange: (patch: Partial<TimeRangeProps['value']>) => void;
}

function TimeRange({ name, value, onChange }: TimeRangeProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <div className="flex items-center gap-2">
        <input
          type="time"
          aria-label={`${name}, Beginn`}
          value={value.startTime}
          onChange={(e) => onChange({ startTime: e.target.value })}
          className={`w-31.5 tabular-nums ${fieldInput}`}
        />
        bis
        <input
          type="time"
          aria-label={`${name}, Ende`}
          value={value.endTime}
          onChange={(e) => onChange({ endTime: e.target.value })}
          className={`w-31.5 tabular-nums ${fieldInput}`}
        />
      </div>
      <Checkbox
        label="+1 Tag"
        checked={value.spansMidnight}
        onChange={(spansMidnight) => onChange({ spansMidnight })}
      />
      <span className="text-slate-500 tabular-nums">
        {formatHours(
          calculateShiftDurationHours(
            value.startTime,
            value.endTime,
            value.spansMidnight,
            false,
          ),
        )}
      </span>
    </div>
  );
}

interface ShiftRuleFieldsProps {
  rule: ShiftRule;
  onChange: (patch: Partial<ShiftRule>) => void;
}

export function ShiftRuleFields({ rule, onChange }: ShiftRuleFieldsProps) {
  const patchDay = (
    day: DayOverrideKey,
    patch: Partial<WeekendTimeOverride>,
  ) => {
    onChange({
      dayOverrides: {
        ...rule.dayOverrides,
        [day]: {
          ...(getDayOverride(rule, day) ?? getInitialDayOverride(rule, day)),
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4">
        <div className="w-full sm:w-72">
          <label htmlFor={`${rule.id}-label`} className={fieldLabel}>
            Bezeichnung im Kalender
          </label>
          <input
            id={`${rule.id}-label`}
            type="text"
            required
            value={rule.label}
            onChange={(e) => onChange({ label: e.target.value })}
            className={`w-full ${fieldInput}`}
          />
        </div>
        {!rule.allDay && (
          <>
            <div className="w-full sm:w-72">
              <label htmlFor={`${rule.id}-location`} className={fieldLabel}>
                Ort
              </label>
              <input
                id={`${rule.id}-location`}
                type="text"
                value={rule.location}
                onChange={(e) => onChange({ location: e.target.value })}
                className={`w-full ${fieldInput}`}
              />
            </div>
            <div>
              <label htmlFor={`${rule.id}-reminder`} className={fieldLabel}>
                Erinnerung (Minuten vorher)
              </label>
              <input
                id={`${rule.id}-reminder`}
                type="number"
                min={0}
                max={1440}
                value={rule.reminderMinutes}
                onChange={(e) =>
                  onChange({
                    reminderMinutes: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={`w-24 tabular-nums ${fieldInput}`}
              />
            </div>
          </>
        )}
      </div>

      <div>
        <p className={fieldLabel}>Zeit</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {!rule.allDay && (
            <TimeRange name={rule.code} value={rule} onChange={onChange} />
          )}
          <Checkbox
            label="Ganztägig"
            checked={rule.allDay}
            onChange={(allDay) =>
              onChange({
                allDay,
                spansMidnight: allDay ? false : rule.spansMidnight,
              })
            }
          />
        </div>
      </div>

      {!rule.allDay && (
        <div>
          <p className={fieldLabel}>Andere Zeiten am</p>
          <div className="space-y-1">
            {DAY_KEYS.map((day) => {
              const override = getDayOverride(rule, day);
              return (
                <div
                  key={day}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2"
                >
                  <div className="w-24">
                    <Checkbox
                      label={DAY_LABELS[day]}
                      checked={Boolean(override?.enabled)}
                      onChange={(enabled) => patchDay(day, { enabled })}
                    />
                  </div>
                  {override?.enabled && (
                    <TimeRange
                      name={`${rule.code}, ${DAY_LABELS[day]}`}
                      value={override}
                      onChange={(patch) => patchDay(day, patch)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Checkbox
        label="In den Kalender übernehmen"
        checked={rule.includeInCalendar}
        onChange={(includeInCalendar) => onChange({ includeInCalendar })}
      />
    </div>
  );
}
