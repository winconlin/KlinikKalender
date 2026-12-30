import {
  AppSettings,
  AppStoreState,
  CalendarEvent,
  CancelledEventRecord,
  ChangeType,
  DepartmentType,
  RawShiftEntry,
  SchedulePlan,
  ShiftChangeRecord,
  ShiftRule,
} from '../types/schedule';
import {
  DEPARTMENT_LABELS,
  DEPARTMENT_SHORT_LABELS,
} from '../data/defaultShiftRules';

const DOCTOR_ALIASES: Record<string, string> = {
  mueller: 'Müller',
  müller: 'Müller',
  schaefer: 'Schäfer',
  schäfer: 'Schäfer',
  kraemer: 'Krämer',
  krämer: 'Krämer',
  boehm: 'Böhm',
  böhm: 'Böhm',
  koenig: 'König',
  könig: 'König',
};

const NON_DOCTOR_TOKENS = new Set([
  'mo', 'di', 'mi', 'do', 'fr', 'sa', 'so',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag',
  'notarzt', 'na', 'zna', 'its', 'icu', 'cpu', 'hkl', 'epu', 'ukg',
  'echo', 'echokardiographie', 'tagesklinik', 'station', 'zimmer',
  'oberärzte', 'oberaerzte', 'assistenten', 'dienstärzte', 'dienstaerzte',
  'urlaub', 'zeitausgleich', 'za', 'frei', 'krank', 'wahlfrei', 'wf',
  'fortbildung', 'fb', 'elternzeit', 'ez', 'administration', 'adm', 'cpr', 'block',
  'visite', 'hausdienst', 'hintergrund', 'dienst', 'kalenderwoche', 'kw',
  'ab', 'bis', 'nur', 'vormittags', 'nachmittags', 'halbtags', 'vertretung',
  'oa', 'ca', 'fa', 'aa', 'pj', 'tag', 'nacht', 'spät', 'früh',
]);

/**
 * Validates that a parsed token is an actual person name and NOT a date,
 * weekday abbreviation ("Mi."), room/area label, or clinical role ("Notarzt", "ZNA").
 */
export function isValidDoctorName(candidate: string): boolean {
  const cleaned = candidate.replace(/\.+$/g, '').trim();
  if (!cleaned || cleaned.length < 2) return false;
  // Reject any token containing digits (e.g. "07.12.", "13.01.", "25./26.", "04./05.")
  if (/\d/.test(cleaned)) return false;
  // Must contain at least two letters
  if (!/[A-Za-zÄÖÜäöüß]{2,}/.test(cleaned)) return false;
  // Reject standalone punctuation or weekday/role keywords
  const lower = cleaned.toLowerCase();
  if (NON_DOCTOR_TOKENS.has(lower)) return false;
  if (/^(bis|ab|nur|station|zimmer|kw)\b/i.test(lower)) return false;
  if (/^(mo|di|mi|do|fr|sa|so)(\s*[-/,]\s*(mo|di|mi|do|fr|sa|so))+$/i.test(lower)) {
    return false;
  }
  return true;
}

/**
 * Normalizes a doctor name from schedule cells:
 * - Removes part-time percentage suffixes ("Lindner 80%" -> "Lindner")
 * - Removes academic titles ("Dr. Mustermann" -> "Mustermann")
 * - Normalizes common German umlaut spelling variants ("Mueller" -> "Müller")
 */
export function normalizeDoctorName(raw: string): string {
  const cleaned = raw
    .replace(/\b(dr\.?|prof\.?|med\.?)\s+/gi, '')
    .replace(/\s+\d{1,3}\s*%/g, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  const alias = DOCTOR_ALIASES[cleaned.toLowerCase()];
  return alias ?? cleaned;
}

/**
 * Extracts one or more doctors from compound cells such as:
 * - "Mustermann/Bergmann" -> Mustermann, Bergmann (shared)
 * - "Vogel (Krämer)" -> Vogel + Krämer (Vertretung/Backup)
 * - "Beispiel (22.-24.)" / "Beispiel (07.12.)" / "Beispiel (25./26.)" / "Beispiel (bis 06.01.)" -> Beispiel + date note
 * - "Beispiel (Notarzt)" / "Beispiel (ZNA)" / "Beispiel (Mi.)" -> Beispiel + role/weekday note (NEVER a second doctor!)
 */
export function extractDoctorsFromCell(
  cellValue: string
): Array<{ name: string; raw: string; subNote?: string }> {
  const trimmed = cellValue.trim();
  if (!trimmed || trimmed === '-' || trimmed === '–') return [];

  // Handle parenthetical content: "Name (content)" or "Name( content)"
  const parenMatch = trimmed.match(/^([^(]+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const primary = normalizeDoctorName(parenMatch[1]);
    const innerRaw = parenMatch[2].trim();
    const innerNorm = normalizeDoctorName(innerRaw);

    if (!isValidDoctorName(primary)) return [];

    // If parenthetical content is NOT a valid doctor name (e.g. "07.12.", "13.01.", "25./26.",
    // "04./05.", "bis 06.01.", "ab 06.01.", "Mi.", "Notarzt", "ZNA"), keep it purely as a note!
    if (!isValidDoctorName(innerRaw) || !isValidDoctorName(innerNorm)) {
      return [{ name: primary, raw: trimmed, subNote: innerRaw }];
    }

    // Otherwise treat parenthetical as a backup/parallel colleague (e.g. "Vogel (Krämer)")
    const results: Array<{ name: string; raw: string; subNote?: string }> = [
      { name: primary, raw: trimmed },
    ];
    if (innerNorm.toLowerCase() !== primary.toLowerCase()) {
      results.push({
        name: innerNorm,
        raw: trimmed,
        subNote: `Vertretung / Parallel (${primary})`,
      });
    }
    return results;
  }

  // Handle slash-separated shared assignments like "Mustermann/Bergmann"
  if (trimmed.includes('/')) {
    const parts = trimmed
      .split('/')
      .map((p) => normalizeDoctorName(p))
      .filter((name) => isValidDoctorName(name));
    if (parts.length === 0) return [];
    return parts.map((name) => ({
      name,
      raw: trimmed,
      subNote: parts.length > 1 ? `Geteilt (${trimmed})` : undefined,
    }));
  }

  const single = normalizeDoctorName(trimmed);
  return isValidDoctorName(single) ? [{ name: single, raw: trimmed }] : [];
}

/**
 * Adds a number of calendar days to a YYYY-MM-DD date using pure UTC arithmetic.
 * Immune to local timezone and daylight-saving time shifts.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month, day + days));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function isWeekendIsoDate(isoDate: string): boolean {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const d = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  const dow = d.getUTCDay();
  return dow === 0 || dow === 6;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function calculateShiftDurationHours(
  startTime: string,
  endTime: string,
  spansMidnight: boolean,
  allDay = false
): number {
  if (allDay) return 0;
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  let diff = endMin - startMin;
  if (spansMidnight || diff <= 0) {
    diff += 24 * 60;
  }
  return Math.round((diff / 60) * 100) / 100;
}

export function slugifyForUid(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Deterministic RFC 5545 UID per doctor + department + date + slot key.
 * Keeping the UID stable across plan versions allows Outlook, Apple Calendar,
 * and Google Calendar to update or cancel existing events automatically on re-import.
 */
export function buildDeterministicUid(
  department: DepartmentType,
  doctorNormalized: string,
  date: string,
  slotKey = 'main'
): string {
  const cleanDate = date.replace(/-/g, '');
  const docSlug = slugifyForUid(doctorNormalized) || 'arzt';
  const slotSlug = slugifyForUid(slotKey) || 'main';
  return `klinikplan-${department}-${docSlug}-${cleanDate}-${slotSlug}@klinikplan.local`;
}

/**
 * Determines the logical slot key for a shift entry so that if a doctor's shift
 * on the same day changes (e.g. Fost -> Sost on Intensivstation), it reuses the
 * same UID and increments SEQUENCE rather than creating a duplicate event.
 */
export function getSlotKeyForEntry(
  department: DepartmentType,
  entry: RawShiftEntry
): string {
  if (department === 'intensiv') {
    // Oberärzte can have both a day shift (OT) and an Intensiv-Visite (H) on the same day
    if (entry.code.toUpperCase() === 'H') return 'its-visite';
    return 'its-shift';
  }
  if (department === 'kardiologie_dienst') {
    const lower = entry.code.toLowerCase();
    if (lower.includes('visite')) return 'kard-visite';
    if (lower.includes('hintergrund')) return 'kard-hintergrund';
    return 'kard-hausdienst';
  }
  // Stationsbesetzung: one main weekday assignment slot
  return 'kard-station';
}

export function resolveRuleForEntry(
  code: string,
  department: DepartmentType,
  rules: ShiftRule[]
): ShiftRule {
  const norm = code.trim().toLowerCase();
  const exact = rules.find(
    (r) => r.department === department && r.code.toLowerCase() === norm
  );
  if (exact) return exact;

  const partial = rules.find(
    (r) =>
      r.department === department &&
      (norm.includes(r.code.toLowerCase()) || r.code.toLowerCase().includes(norm))
  );
  if (partial) return partial;

  const anyDept = rules.find((r) => r.code.toLowerCase() === norm);
  if (anyDept) return anyDept;

  // Safe fallback rule if an unknown shift code is encountered
  return {
    id: `fallback-${department}-${slugifyForUid(code)}`,
    code,
    label: code,
    department,
    category: 'sonder',
    startTime: '08:00',
    endTime: '16:30',
    spansMidnight: false,
    allDay: false,
    includeInCalendar: true,
    reminderMinutes: 60,
    location: DEPARTMENT_LABELS[department],
  };
}

export function getIsoWeekday(isoDate: string): number | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const d = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  return d.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
}

export function resolveEffectiveTiming(rule: ShiftRule, isoDate: string) {
  if (!rule.allDay) {
    const dow = getIsoWeekday(isoDate);
    let activeOverride = undefined;
    if (dow === 5 && rule.dayOverrides?.fri?.enabled) {
      activeOverride = rule.dayOverrides.fri;
    } else if (dow === 6 && rule.dayOverrides?.sat?.enabled) {
      activeOverride = rule.dayOverrides.sat;
    } else if (dow === 0 && rule.dayOverrides?.sun?.enabled) {
      activeOverride = rule.dayOverrides.sun;
    } else if ((dow === 0 || dow === 6) && rule.weekendOverride?.enabled) {
      activeOverride = rule.weekendOverride;
    }

    if (activeOverride) {
      const { startTime, endTime, spansMidnight } = activeOverride;
      const endDate = spansMidnight ? addDaysToIsoDate(isoDate, 1) : isoDate;
      return {
        startTime,
        endTime,
        spansMidnight,
        endDate,
        durationHours: calculateShiftDurationHours(
          startTime,
          endTime,
          spansMidnight,
          false
        ),
      };
    }
  }

  const endDate = rule.allDay
    ? isoDate
    : rule.spansMidnight
    ? addDaysToIsoDate(isoDate, 1)
    : isoDate;
  return {
    startTime: rule.startTime,
    endTime: rule.endTime,
    spansMidnight: rule.allDay ? false : rule.spansMidnight,
    endDate,
    durationHours: calculateShiftDurationHours(
      rule.startTime,
      rule.endTime,
      rule.spansMidnight,
      rule.allDay
    ),
  };
}

export interface DiffResult {
  changes: ShiftChangeRecord[];
  nextUidSequences: Record<string, number>;
  nextCancelledEvents: Record<string, CancelledEventRecord>;
  summaryCounts: {
    added: number;
    modified: number;
    removed: number;
    unchanged: number;
  };
}

/**
 * Compares a previous schedule plan version against an incoming plan for the same
 * department + year + month. Detects added, modified, and removed shifts across all
 * doctors, increments RFC 5545 SEQUENCE numbers, and records cancelled events.
 */
export function diffSchedulePlans(
  previousPlan: SchedulePlan | undefined,
  nextPlan: SchedulePlan,
  existingSequences: Record<string, number>,
  existingCancelled: Record<string, CancelledEventRecord>,
  rules: ShiftRule[],
  detectedAt = new Date().toISOString()
): DiffResult {
  const nextUidSequences = { ...existingSequences };
  const nextCancelledEvents = { ...existingCancelled };
  const changes: ShiftChangeRecord[] = [];

  const toKeyMap = (plan?: SchedulePlan) => {
    const map = new Map<string, RawShiftEntry>();
    if (!plan) return map;
    for (const entry of plan.entries) {
      const slot = getSlotKeyForEntry(plan.department, entry);
      const uid = buildDeterministicUid(
        plan.department,
        entry.doctorNormalized,
        entry.date,
        slot
      );
      map.set(uid, entry);
    }
    return map;
  };

  const prevMap = toKeyMap(previousPlan);
  const nextMap = toKeyMap(nextPlan);
  const fromVersion = previousPlan ? previousPlan.version : 0;
  const toVersion = nextPlan.version;

  let added = 0;
  let modified = 0;
  let removed = 0;
  let unchanged = 0;

  // Check additions & modifications
  for (const [uid, newEntry] of nextMap.entries()) {
    const oldEntry = prevMap.get(uid);
    const newRule = resolveRuleForEntry(
      newEntry.code,
      nextPlan.department,
      rules
    );

    // If it was previously cancelled, resurrect with incremented sequence
    if (nextCancelledEvents[uid]) {
      delete nextCancelledEvents[uid];
    }

    if (!oldEntry) {
      added += 1;
      const seq = (nextUidSequences[uid] ?? -1) + 1;
      nextUidSequences[uid] = seq;
      if (previousPlan) {
        changes.push({
          id: `chg-${uid}-v${toVersion}-${Date.now()}-${added}`,
          detectedAt,
          department: nextPlan.department,
          departmentLabel: nextPlan.departmentLabel,
          year: nextPlan.year,
          month: nextPlan.month,
          fromVersion,
          toVersion,
          doctorNormalized: newEntry.doctorNormalized,
          date: newEntry.date,
          changeType: 'added',
          newCode: newEntry.code,
          newLabel: newRule.label,
          uid,
          sequence: seq,
        });
      }
    } else {
      const changed =
        oldEntry.code.toLowerCase() !== newEntry.code.toLowerCase() ||
        (oldEntry.subArea ?? '') !== (newEntry.subArea ?? '');
      if (changed) {
        modified += 1;
        const seq = (nextUidSequences[uid] ?? 0) + 1;
        nextUidSequences[uid] = seq;
        const oldRule = resolveRuleForEntry(
          oldEntry.code,
          nextPlan.department,
          rules
        );
        changes.push({
          id: `chg-${uid}-v${toVersion}-${Date.now()}-${modified}`,
          detectedAt,
          department: nextPlan.department,
          departmentLabel: nextPlan.departmentLabel,
          year: nextPlan.year,
          month: nextPlan.month,
          fromVersion,
          toVersion,
          doctorNormalized: newEntry.doctorNormalized,
          date: newEntry.date,
          changeType: 'modified',
          oldCode: oldEntry.code,
          newCode: newEntry.code,
          oldLabel: oldRule.label,
          newLabel: newRule.label,
          uid,
          sequence: seq,
        });
      } else {
        unchanged += 1;
        if (nextUidSequences[uid] === undefined) {
          nextUidSequences[uid] = 0;
        }
      }
    }
  }

  // Check removals (present in previous plan, missing in new plan)
  for (const [uid, oldEntry] of prevMap.entries()) {
    if (!nextMap.has(uid)) {
      removed += 1;
      const seq = (nextUidSequences[uid] ?? 0) + 1;
      nextUidSequences[uid] = seq;
      const oldRule = resolveRuleForEntry(
        oldEntry.code,
        nextPlan.department,
        rules
      );
      nextCancelledEvents[uid] = {
        uid,
        sequence: seq,
        department: nextPlan.department,
        departmentLabel: nextPlan.departmentLabel,
        doctorNormalized: oldEntry.doctorNormalized,
        date: oldEntry.date,
        code: oldEntry.code,
        summary: `${DEPARTMENT_SHORT_LABELS[nextPlan.department]}: ${oldRule.label}`,
        cancelledAt: detectedAt,
      };
      changes.push({
        id: `chg-${uid}-v${toVersion}-${Date.now()}-${removed}`,
        detectedAt,
        department: nextPlan.department,
        departmentLabel: nextPlan.departmentLabel,
        year: nextPlan.year,
        month: nextPlan.month,
        fromVersion,
        toVersion,
        doctorNormalized: oldEntry.doctorNormalized,
        date: oldEntry.date,
        changeType: 'removed',
        oldCode: oldEntry.code,
        oldLabel: oldRule.label,
        uid,
        sequence: seq,
      });
    }
  }

  return {
    changes,
    nextUidSequences,
    nextCancelledEvents,
    summaryCounts: { added, modified, removed, unchanged },
  };
}

/**
 * Collects all unique normalized doctor names across all stored plans.
 */
export function getAllKnownDoctors(plans: SchedulePlan[]): string[] {
  const set = new Set<string>();
  for (const plan of plans) {
    for (const doc of plan.doctors) {
      const norm = normalizeDoctorName(doc);
      if (isValidDoctorName(norm)) set.add(norm);
    }
    for (const entry of plan.entries) {
      if (isValidDoctorName(entry.doctorNormalized)) {
        set.add(entry.doctorNormalized);
      }
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
}

/**
 * Resolves concrete calendar events for a selected doctor across all active plans,
 * applying persistent shift time rules, overnight end-date calculations, and change flags.
 */
export function resolveCalendarEventsForDoctor(
  state: AppStoreState,
  doctorName: string,
  options?: {
    departmentFilter?: DepartmentType | 'all';
    includeExcludedRules?: boolean;
    includeCancelled?: boolean;
  }
): CalendarEvent[] {
  const targetNorm = normalizeDoctorName(doctorName).toLowerCase();
  if (!targetNorm) return [];

  const deptFilter = options?.departmentFilter ?? 'all';
  const includeExcluded = options?.includeExcludedRules ?? false;
  const includeCancelled =
    options?.includeCancelled ?? state.settings.includeCancelledInIcs;

  // Map latest change per UID
  const latestChangeByUid = new Map<string, ChangeType>();
  for (const chg of state.changes) {
    if (!latestChangeByUid.has(chg.uid)) {
      latestChangeByUid.set(chg.uid, chg.changeType);
    }
  }

  const events: CalendarEvent[] = [];

  for (const plan of state.plans) {
    if (deptFilter !== 'all' && plan.department !== deptFilter) continue;

    for (const entry of plan.entries) {
      if (entry.doctorNormalized.toLowerCase() !== targetNorm) continue;

      const rule = resolveRuleForEntry(
        entry.code,
        plan.department,
        state.settings.shiftRules
      );
      if (!includeExcluded && !rule.includeInCalendar) continue;

      const slot = getSlotKeyForEntry(plan.department, entry);
      const uid = buildDeterministicUid(
        plan.department,
        entry.doctorNormalized,
        entry.date,
        slot
      );
      const sequence = state.uidSequences[uid] ?? 0;
      const timing = resolveEffectiveTiming(rule, entry.date);
      const prefix = state.settings.includeDepartmentPrefix
        ? `${DEPARTMENT_SHORT_LABELS[plan.department]}: `
        : '';
      const subSuffix = entry.subArea ? ` (${entry.subArea})` : '';
      const summary = `${prefix}${rule.label}${subSuffix}`;

      const descLines = [
        `Abteilung: ${plan.departmentLabel}`,
        `Dienstkürzel: ${entry.code} (${rule.label})`,
        `Arzt/Ärztin: ${entry.doctorNormalized}`,
      ];
      if (entry.subArea) descLines.push(`Bereich / Hinweis: ${entry.subArea}`);
      if (entry.notes) descLines.push(`Notiz: ${entry.notes}`);
      if (timing.spansMidnight) {
        descLines.push(
          `Über-Mitternacht-Dienst: ${entry.date} ${timing.startTime} bis ${timing.endDate} ${timing.endTime}`
        );
      }
      descLines.push(`Quelle: ${plan.fileName} (v${plan.version})`);

      events.push({
        uid,
        sequence,
        status: 'CONFIRMED',
        department: plan.department,
        departmentLabel: plan.departmentLabel,
        doctorNormalized: entry.doctorNormalized,
        code: entry.code,
        label: rule.label,
        summary,
        description: descLines.join('\n'),
        location: rule.location || plan.departmentLabel,
        category: rule.category,
        date: entry.date,
        endDate: timing.endDate,
        startTime: timing.startTime,
        endTime: timing.endTime,
        spansMidnight: timing.spansMidnight,
        allDay: rule.allDay,
        durationHours: timing.durationHours,
        reminderMinutes:
          rule.reminderMinutes ?? state.settings.defaultReminderMinutes,
        planId: plan.id,
        planVersion: plan.version,
        subArea: entry.subArea,
        recentChange: latestChangeByUid.get(uid),
      });
    }
  }

  if (includeCancelled) {
    for (const cancelled of Object.values(state.cancelledEvents)) {
      if (cancelled.doctorNormalized.toLowerCase() !== targetNorm) continue;
      if (deptFilter !== 'all' && cancelled.department !== deptFilter) continue;

      const rule = resolveRuleForEntry(
        cancelled.code,
        cancelled.department,
        state.settings.shiftRules
      );
      const timing = resolveEffectiveTiming(rule, cancelled.date);
      events.push({
        uid: cancelled.uid,
        sequence: cancelled.sequence,
        status: 'CANCELLED',
        department: cancelled.department,
        departmentLabel: cancelled.departmentLabel,
        doctorNormalized: cancelled.doctorNormalized,
        code: cancelled.code,
        label: rule.label,
        summary: `[ENTFALLEN] ${cancelled.summary}`,
        description: `Dieser Dienst (${cancelled.code}) wurde in einer neueren Dienstplan-Version entfernt.`,
        location: rule.location || cancelled.departmentLabel,
        category: rule.category,
        date: cancelled.date,
        endDate: timing.endDate,
        startTime: timing.startTime,
        endTime: timing.endTime,
        spansMidnight: timing.spansMidnight,
        allDay: rule.allDay,
        durationHours: 0,
        reminderMinutes: 0,
        recentChange: 'removed',
      });
    }
  }

  return events.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.startTime.localeCompare(b.startTime);
  });
}

/** Events that differ from the plan version the user imported before. */
export function filterChangedEvents(events: CalendarEvent[]): CalendarEvent[] {
  return events.filter(
    (ev) =>
      ev.status === 'CANCELLED' ||
      ev.recentChange !== undefined ||
      ev.sequence > 0
  );
}

// --- RFC 5545 iCalendar (.ics) Generation ---

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * Folds lines longer than 75 octets per RFC 5545 Section 3.1
 */
export function foldIcsLine(line: string): string {
  const maxLen = 73;
  if (line.length <= maxLen) return line;
  const parts: string[] = [];
  let remaining = line;
  parts.push(remaining.slice(0, maxLen));
  remaining = remaining.slice(maxLen);
  while (remaining.length > 0) {
    parts.push(' ' + remaining.slice(0, maxLen - 1));
    remaining = remaining.slice(maxLen - 1);
  }
  return parts.join('\r\n');
}

function formatIcsLocalDateTime(isoDate: string, hhmm: string): string {
  const datePart = isoDate.replace(/-/g, '');
  const [h, m] = hhmm.split(':');
  return `${datePart}T${String(h ?? '00').padStart(2, '0')}${String(
    m ?? '00'
  ).padStart(2, '0')}00`;
}

function formatIcsDateOnly(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function formatUtcStamp(date: Date): string {
  const y = date.getUTCFullYear();
  const mo = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const h = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const s = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${mo}${d}T${h}${mi}${s}Z`;
}

export function generateIcsContent(
  events: CalendarEvent[],
  settings: Pick<AppSettings, 'calendarName' | 'timezone'>,
  doctorName?: string,
  now = new Date()
): string {
  const tz = settings.timezone || 'Europe/Berlin';
  const calTitle = doctorName
    ? `${settings.calendarName} (${doctorName})`
    : settings.calendarName;
  const dtStamp = formatUtcStamp(now);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KlinikPlan//Dienstplan ICS Generator//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calTitle)}`,
    `X-WR-TIMEZONE:${tz}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT4H',
    'X-PUBLISHED-TTL:PT4H',
    // Standard Europe/Berlin VTIMEZONE block for Apple Calendar, Outlook & Android
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Berlin',
    'X-LIC-LOCATION:Europe/Berlin',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'TZNAME:CEST',
    'DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'TZNAME:CET',
    'DTSTART:19701025T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`SEQUENCE:${ev.sequence}`);
    lines.push(`STATUS:${ev.status}`);

    if (ev.allDay) {
      const exclusiveEnd = addDaysToIsoDate(ev.endDate || ev.date, 1);
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDateOnly(ev.date)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDateOnly(exclusiveEnd)}`);
      lines.push('TRANSP:TRANSPARENT');
    } else {
      lines.push(
        `DTSTART;TZID=${tz}:${formatIcsLocalDateTime(ev.date, ev.startTime)}`
      );
      lines.push(
        `DTEND;TZID=${tz}:${formatIcsLocalDateTime(ev.endDate, ev.endTime)}`
      );
      lines.push('TRANSP:OPAQUE');
    }

    lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`);
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    lines.push(`CATEGORIES:${escapeIcsText(ev.departmentLabel)}`);

    if (ev.status === 'CONFIRMED' && ev.reminderMinutes > 0 && !ev.allDay) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(`Erinnerung: ${ev.summary}`)}`);
      lines.push(`TRIGGER:-PT${ev.reminderMinutes}M`);
      lines.push('END:VALARM');
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function buildOutlookWebDeepLink(ev: CalendarEvent): string {
  const params = new URLSearchParams();
  params.set('path', '/calendar/action/compose');
  params.set('rru', 'addevent');
  params.set('subject', ev.summary);
  params.set('body', ev.description);
  if (ev.location) params.set('location', ev.location);
  if (ev.allDay) {
    params.set('allday', 'true');
    params.set('startdt', ev.date);
    params.set('enddt', addDaysToIsoDate(ev.endDate, 1));
  } else {
    params.set('startdt', `${ev.date}T${ev.startTime}:00`);
    params.set('enddt', `${ev.endDate}T${ev.endTime}:00`);
  }
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
}

export function buildGoogleCalendarQuickLink(ev: CalendarEvent): string {
  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');
  params.set('text', ev.summary);
  params.set('details', ev.description);
  if (ev.location) params.set('location', ev.location);
  params.set('ctz', 'Europe/Berlin');
  if (ev.allDay) {
    const start = formatIcsDateOnly(ev.date);
    const end = formatIcsDateOnly(addDaysToIsoDate(ev.endDate, 1));
    params.set('dates', `${start}/${end}`);
  } else {
    const start = formatIcsLocalDateTime(ev.date, ev.startTime);
    const end = formatIcsLocalDateTime(ev.endDate, ev.endTime);
    params.set('dates', `${start}/${end}`);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
