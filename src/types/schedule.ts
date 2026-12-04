export type DepartmentType =
  | 'intensiv'
  | 'kardiologie_dienst'
  | 'kardiologie_station';

export type ShiftCategory =
  | 'frueh'
  | 'spaet'
  | 'nacht'
  | 'bereitschaft'
  | 'visite'
  | 'station'
  | 'sonder'
  | 'frei';

export type DayOverrideKey = 'fri' | 'sat' | 'sun';

export interface WeekendTimeOverride {
  enabled: boolean;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  spansMidnight: boolean;
}

export interface ShiftRule {
  id: string;
  code: string;
  label: string;
  department: DepartmentType;
  category: ShiftCategory;
  startTime: string; // HH:MM (Mo-Do default, or Mo-Fr if no fri override)
  endTime: string; // HH:MM
  spansMidnight: boolean;
  allDay: boolean;
  weekendOverride?: WeekendTimeOverride;
  dayOverrides?: Partial<Record<DayOverrideKey, WeekendTimeOverride>>;
  includeInCalendar: boolean;
  reminderMinutes: number; // 0 = no reminder
  colorHex: string;
  location: string;
  notes?: string;
}

export interface RawShiftEntry {
  date: string; // YYYY-MM-DD
  endDate?: string; // optional inclusive end date YYYY-MM-DD
  doctorRaw: string;
  doctorNormalized: string;
  code: string;
  subArea?: string; // e.g., "Zimmer 8-10" or "Vertretung/Backup"
  notes?: string;
}

export interface SchedulePlan {
  id: string;
  department: DepartmentType;
  departmentLabel: string;
  year: number;
  month: number; // 1-12
  monthLabel: string;
  version: number;
  planDateLabel?: string;
  fileName: string;
  importedAt: string; // ISO string
  sourceFormat: 'pdf' | 'image' | 'docx' | 'xlsx' | 'csv' | 'seed';
  doctors: string[];
  entries: RawShiftEntry[];
}

export type ChangeType = 'added' | 'modified' | 'removed';

export interface ShiftChangeRecord {
  id: string;
  detectedAt: string;
  department: DepartmentType;
  departmentLabel: string;
  year: number;
  month: number;
  fromVersion: number;
  toVersion: number;
  doctorNormalized: string;
  date: string;
  changeType: ChangeType;
  oldCode?: string;
  newCode?: string;
  oldLabel?: string;
  newLabel?: string;
  uid: string;
  sequence: number;
}

export interface CancelledEventRecord {
  uid: string;
  sequence: number;
  department: DepartmentType;
  departmentLabel: string;
  doctorNormalized: string;
  date: string;
  code: string;
  summary: string;
  cancelledAt: string;
}

export interface CalendarEvent {
  uid: string;
  sequence: number;
  status: 'CONFIRMED' | 'CANCELLED';
  department: DepartmentType;
  departmentLabel: string;
  doctorNormalized: string;
  code: string;
  label: string;
  summary: string;
  description: string;
  location: string;
  category: ShiftCategory;
  colorHex: string;
  date: string; // YYYY-MM-DD (shift start date)
  endDate: string; // YYYY-MM-DD (shift end date; next day if spansMidnight)
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  spansMidnight: boolean;
  allDay: boolean;
  durationHours: number;
  reminderMinutes: number;
  planId?: string;
  planVersion?: number;
  subArea?: string;
  recentChange?: ChangeType;
}

export interface AppSettings {
  shiftRules: ShiftRule[];
  calendarName: string;
  defaultReminderMinutes: number;
  timezone: string;
  includeDepartmentPrefix: boolean;
  includeCancelledInIcs: boolean;
}

export interface AppStoreState {
  selectedDoctor: string;
  plans: SchedulePlan[];
  changes: ShiftChangeRecord[];
  uidSequences: Record<string, number>;
  cancelledEvents: Record<string, CancelledEventRecord>;
  settings: AppSettings;
}

export interface ParsedSchedulePreview {
  department: DepartmentType;
  departmentLabel: string;
  year: number;
  month: number;
  monthLabel: string;
  planDateLabel?: string;
  fileName: string;
  sourceFormat: SchedulePlan['sourceFormat'];
  doctors: string[];
  entries: RawShiftEntry[];
  warnings?: string[];
}

export interface AttachedSampleFile {
  id: string;
  title: string;
  fileName: string;
  publicPath: string;
  department: DepartmentType;
  departmentLabel: string;
  periodLabel: string;
  alreadySeeded: boolean;
}
