import React, { useMemo, useRef, useState } from 'react';
import { Loader2, Trash2, Upload } from 'lucide-react';
import {
  CancelledEventRecord,
  DepartmentType,
  ParsedSchedulePreview,
  SchedulePlan,
  ShiftRule,
} from '../types/schedule';
import { DEPARTMENT_SHORT_LABELS } from '../data/defaultShiftRules';
import { diffSchedulePlans } from '../utils/shiftEngine';
import { parseFileInBrowser } from '../utils/clientScheduleParser';
import { formatDate, formatShortDate, formatSubArea } from '../utils/format';
import { ChangeTable } from './ChangeTable';
import {
  SegmentedControl,
  card,
  dangerButton,
  fieldInput,
  iconButton,
  primaryButton,
  secondaryButton,
} from './ui';

interface PlanImportViewProps {
  selectedDoctor: string;
  plans: SchedulePlan[];
  hasBackend: boolean;
  uidSequences: Record<string, number>;
  cancelledEvents: Record<string, CancelledEventRecord>;
  shiftRules: ShiftRule[];
  onCommitPreview: (preview: ParsedSchedulePreview) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
  onClearDemoPlans: () => Promise<void>;
}

const MAX_COLLAPSED_ROWS = 15;

export function PlanImportView({
  selectedDoctor,
  plans,
  hasBackend,
  uidSequences,
  cancelledEvents,
  shiftRules,
  onCommitPreview,
  onDeletePlan,
  onClearDemoPlans,
}: PlanImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [departmentHint, setDepartmentHint] = useState<DepartmentType | 'auto'>(
    'auto',
  );
  const [isDragging, setIsDragging] = useState(false);
  const [parsingFileName, setParsingFileName] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedSchedulePreview | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);
  const [previewPerson, setPreviewPerson] = useState<'ich' | 'alle'>('ich');
  const [showAllEntries, setShowAllEntries] = useState(false);
  const [planToDelete, setPlanToDelete] = useState<string | null>(null);

  const replacedPlan = preview
    ? plans.find(
        (p) =>
          p.department === preview.department &&
          p.year === preview.year &&
          p.month === preview.month,
      )
    : undefined;

  const previewChanges = useMemo(() => {
    if (!preview || !replacedPlan) return [];
    return diffSchedulePlans(
      replacedPlan,
      {
        ...preview,
        id: replacedPlan.id,
        version: replacedPlan.version + 1,
        importedAt: '',
      },
      uidSequences,
      cancelledEvents,
      shiftRules,
    ).changes;
  }, [preview, replacedPlan, uidSequences, cancelledEvents, shiftRules]);

  const parseFile = async (file: File): Promise<ParsedSchedulePreview> => {
    const hint = departmentHint !== 'auto' ? departmentHint : undefined;
    if (hasBackend) {
      try {
        const formData = new FormData();
        formData.append('file', file);
        if (hint) formData.append('department', hint);
        const res = await fetch('./api/parse', {
          method: 'POST',
          body: formData,
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          return (await res.json()).preview;
        }
      } catch {
        // fall back to the parser in the browser
      }
    }
    return parseFileInBrowser(file, file.name, hint);
  };

  const handleUploadFile = async (file: File) => {
    setErrorMsg(null);
    setParsingFileName(file.name);
    try {
      const parsed = await parseFile(file);
      if (parsed.entries.length === 0) {
        setErrorMsg(
          parsed.warnings?.[0] ??
            'In dieser Datei wurden keine Dienste erkannt.',
        );
        return;
      }
      setPreview(parsed);
      setPreviewPerson('ich');
      setShowAllEntries(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Die Datei konnte nicht gelesen werden.',
      );
    } finally {
      setParsingFileName(null);
    }
  };

  const handleSavePreview = async () => {
    if (!preview) return;
    setIsCommitting(true);
    setErrorMsg(null);
    try {
      await onCommitPreview(preview);
      setPreview(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Der Dienstplan konnte nicht gespeichert werden.',
      );
    } finally {
      setIsCommitting(false);
    }
  };

  const isShownPerson = (name: string) =>
    previewPerson === 'alle' ||
    name.toLowerCase() === selectedDoctor.toLowerCase();

  const errorBox = errorMsg && (
    <p role="alert" className="p-4 text-sm text-red-800 bg-red-50 rounded-lg">
      {errorMsg}
    </p>
  );

  if (preview) {
    const entries = preview.entries
      .filter((e) => isShownPerson(e.doctorNormalized))
      .sort((a, b) => a.date.localeCompare(b.date));
    const visibleEntries = showAllEntries
      ? entries
      : entries.slice(0, MAX_COLLAPSED_ROWS);
    const hasSubAreas = entries.some((e) => formatSubArea(e.subArea));
    const changes = previewChanges.filter((chg) =>
      isShownPerson(chg.doctorNormalized),
    );

    return (
      <section className={`${card} p-4 sm:p-6 space-y-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold">
              {DEPARTMENT_SHORT_LABELS[preview.department]},{' '}
              {preview.monthLabel}
            </h2>
            <p className="mt-1 text-sm text-slate-600 break-all">
              {preview.fileName}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className={secondaryButton}
            >
              Verwerfen
            </button>
            <button
              type="button"
              disabled={isCommitting}
              onClick={handleSavePreview}
              className={primaryButton}
            >
              Dienstplan speichern
            </button>
          </div>
        </div>

        {errorBox}

        {preview.warnings && preview.warnings.length > 0 && (
          <div className="p-4 space-y-1 text-sm text-amber-900 bg-amber-50 rounded-lg">
            {preview.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}

        <SegmentedControl
          label="Person"
          options={[
            ['ich', selectedDoctor],
            ['alle', 'Alle Personen'],
          ]}
          value={previewPerson}
          onChange={(value) => {
            setPreviewPerson(value);
            setShowAllEntries(false);
          }}
        />

        {/* Half-width columns keep the delete button close to its shift */}
        <div className="grid items-start gap-x-12 gap-y-6 lg:grid-cols-2">
          {replacedPlan && (
            <div className="overflow-x-auto scrollbar-none">
              <h3 className="font-display font-semibold">
                Änderungen zum gespeicherten Dienstplan
              </h3>
              {changes.length === 0 ? (
                <p className="mt-2 text-sm text-slate-600">Keine Änderungen</p>
              ) : (
                <ChangeTable
                  key={previewPerson}
                  changes={changes}
                  showPerson={previewPerson === 'alle'}
                />
              )}
            </div>
          )}

          <div className="overflow-x-auto scrollbar-none">
            <h3 className="font-display font-semibold">Erkannte Dienste</h3>
            {entries.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">
                {selectedDoctor} steht nicht in diesem Dienstplan.
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 sm:pr-6 font-normal">Datum</th>
                    {previewPerson === 'alle' && (
                      <th className="py-2 pr-3 sm:pr-6 font-normal max-sm:hidden">
                        Person
                      </th>
                    )}
                    <th
                      className={`py-2 pr-3 sm:pr-6 font-normal ${hasSubAreas ? '' : 'w-full'}`}
                    >
                      Dienst
                    </th>
                    {hasSubAreas && (
                      <th className="py-2 w-full font-normal">Bereich</th>
                    )}
                    <th>
                      <span className="sr-only">Dienst löschen</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleEntries.map((entry, idx) => (
                    <tr key={`${entry.date}-${entry.doctorNormalized}-${idx}`}>
                      <td className="h-10 pr-3 sm:pr-6 tabular-nums whitespace-nowrap">
                        {formatShortDate(entry.date)}
                      </td>
                      {previewPerson === 'alle' && (
                        <td className="pr-3 sm:pr-6 whitespace-nowrap max-sm:hidden">
                          {entry.doctorNormalized}
                        </td>
                      )}
                      <td className="pr-3 sm:pr-6 whitespace-nowrap">
                        <span className="font-semibold">{entry.code}</span>
                        {previewPerson === 'alle' && (
                          <span className="block sm:hidden text-slate-500">
                            {entry.doctorNormalized}
                          </span>
                        )}
                      </td>
                      {hasSubAreas && (
                        <td className="text-slate-600">
                          {formatSubArea(entry.subArea)}
                        </td>
                      )}
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            setPreview({
                              ...preview,
                              entries: preview.entries.filter(
                                (e) => e !== entry,
                              ),
                            })
                          }
                          aria-label={`${entry.code} am ${formatDate(entry.date)} löschen`}
                          className={iconButton}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {entries.length > visibleEntries.length && (
              <button
                type="button"
                onClick={() => setShowAllEntries(true)}
                className={`mt-3 ${secondaryButton}`}
              >
                Alle {entries.length} Dienste anzeigen
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleUploadFile(file);
          }}
          className={`min-h-64 px-6 py-10 flex flex-col items-center justify-center text-center border-2 border-dashed rounded-xl transition-colors ${
            isDragging
              ? 'border-teal-600 bg-teal-50'
              : 'border-slate-300 bg-white'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUploadFile(file);
              e.target.value = '';
            }}
          />

          {parsingFileName ? (
            <div role="status" className="flex flex-col items-center gap-4">
              <Loader2 className="w-7 h-7 text-teal-700 animate-spin" />
              <p className="text-sm break-all">
                {parsingFileName} wird gelesen
              </p>
            </div>
          ) : (
            <>
              <h2 className="font-display text-xl font-semibold">
                Dienstplan hierher ziehen
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                PDF, Foto, Word oder Excel
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`mt-5 ${primaryButton}`}
              >
                <Upload className="w-4 h-4" />
                Datei auswählen
              </button>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
                <label htmlFor="department-hint" className="text-slate-600">
                  Abteilung
                </label>
                <select
                  id="department-hint"
                  value={departmentHint}
                  onChange={(e) =>
                    setDepartmentHint(e.target.value as DepartmentType | 'auto')
                  }
                  className={fieldInput}
                >
                  <option value="auto">Automatisch erkennen</option>
                  {Object.entries(DEPARTMENT_SHORT_LABELS).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </>
          )}
        </div>
        {errorBox}
        {/* With a server the file is uploaded, so the promise only holds without one */}
        {!hasBackend && (
          <p className="text-sm text-slate-600">
            Ihre Datei bleibt auf diesem Gerät.
          </p>
        )}
      </section>

      {plans.length > 0 && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold">
              Gespeicherte Dienstpläne
            </h2>
            {plans.some((p) => p.sourceFormat === 'seed') && (
              <button
                type="button"
                onClick={onClearDemoPlans}
                className={secondaryButton}
              >
                Demo-Pläne löschen
              </button>
            )}
          </div>

          <ul className={`mt-3 divide-y divide-slate-100 text-sm ${card}`}>
            {plans.map((plan) => (
              <li
                key={plan.id}
                className="flex items-center gap-4 min-h-14 py-2 pl-4 sm:pl-6 pr-2 sm:pr-4"
              >
                <div className="flex-1 min-w-0 grid sm:grid-cols-[7rem_8rem_minmax(0,1fr)] gap-x-4">
                  <span className="font-semibold">{plan.monthLabel}</span>
                  <span>{DEPARTMENT_SHORT_LABELS[plan.department]}</span>
                  <span className="text-slate-500 truncate">
                    {plan.fileName}
                  </span>
                </div>
                {planToDelete === plan.id ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPlanToDelete(null)}
                      className={secondaryButton}
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => {
                        setPlanToDelete(null);
                        onDeletePlan(plan.id);
                      }}
                      className={dangerButton}
                    >
                      Löschen
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPlanToDelete(plan.id)}
                    aria-label={`${DEPARTMENT_SHORT_LABELS[plan.department]}, ${plan.monthLabel} löschen`}
                    className={iconButton}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
