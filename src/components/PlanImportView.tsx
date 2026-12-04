import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AttachedSampleFile,
  CancelledEventRecord,
  DepartmentType,
  ParsedSchedulePreview,
  SchedulePlan,
  ShiftChangeRecord,
  ShiftRule,
} from '../types/schedule';
import { DEPARTMENT_LABELS } from '../data/defaultShiftRules';
import { diffSchedulePlans } from '../utils/shiftEngine';
import { parseFileInBrowser } from '../utils/clientScheduleParser';

interface PlanImportViewProps {
  selectedDoctor: string;
  plans: SchedulePlan[];
  attachedSamples: AttachedSampleFile[];
  hasBackend: boolean;
  uidSequences: Record<string, number>;
  cancelledEvents: Record<string, CancelledEventRecord>;
  shiftRules: ShiftRule[];
  onCommitPreview: (preview: ParsedSchedulePreview) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
  onClearDemoPlans: () => Promise<void>;
  onSimulateUpdate: (plan: SchedulePlan) => void;
}

interface ParseResponsePayload {
  preview: ParsedSchedulePreview;
  existingVersion: number;
  nextVersion: number;
  diffSummary: {
    added: number;
    modified: number;
    removed: number;
    unchanged: number;
  };
  detectedChanges: ShiftChangeRecord[];
}

export function PlanImportView({
  selectedDoctor,
  plans,
  attachedSamples,
  hasBackend,
  uidSequences,
  cancelledEvents,
  shiftRules,
  onCommitPreview,
  onDeletePlan,
  onClearDemoPlans,
  onSimulateUpdate,
}: PlanImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [departmentHint, setDepartmentHint] = useState<DepartmentType | 'auto'>(
    'auto'
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parsingLabel, setParsingLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<ParseResponsePayload | null>(
    null
  );
  const [isCommitting, setIsCommitting] = useState(false);
  const [filterPreviewToDoctor, setFilterPreviewToDoctor] = useState(true);
  const [commitSuccessMsg, setCommitSuccessMsg] = useState<string | null>(null);

  const buildLocalParsePayload = (
    preview: ParsedSchedulePreview
  ): ParseResponsePayload => {
    const existingPlan = plans.find(
      (p) =>
        p.department === preview.department &&
        p.year === preview.year &&
        p.month === preview.month
    );
    const nextVersion = existingPlan ? existingPlan.version + 1 : 1;
    const tempPlan: SchedulePlan = {
      ...preview,
      id: `preview-${Date.now()}`,
      version: nextVersion,
      importedAt: new Date().toISOString(),
    };
    const diffPreview = diffSchedulePlans(
      existingPlan,
      tempPlan,
      uidSequences,
      cancelledEvents,
      shiftRules
    );
    return {
      preview,
      existingVersion: existingPlan?.version ?? 0,
      nextVersion,
      diffSummary: diffPreview.summaryCounts,
      detectedChanges: diffPreview.changes,
    };
  };

  const handleUploadFile = async (file: File) => {
    setErrorMsg(null);
    setCommitSuccessMsg(null);
    setIsParsing(true);
    setParsingLabel(`Lese "${file.name}" aus...`);
    try {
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
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const data = await res.json();
            setParseResult(data as ParseResponsePayload);
            return;
          }
        } catch {
          // fall back cleanly to 100% browser-local parser
        }
      }

      const preview = await parseFileInBrowser(file, file.name, hint);
      setParseResult(buildLocalParsePayload(preview));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Fehler beim Auslesen der Datei.'
      );
    } finally {
      setIsParsing(false);
      setParsingLabel('');
    }
  };

  const handleParseSample = async (sample: AttachedSampleFile) => {
    setErrorMsg(null);
    setCommitSuccessMsg(null);
    setIsParsing(true);
    setParsingLabel(`Analysiere PDF "${sample.title}"...`);
    try {
      // Parse sample PDFs directly in the browser for instant offline/GitHub Pages speed,
      // or fall back to server route if needed
      const pdfRes = await fetch(sample.publicPath);
      if (pdfRes.ok) {
        const blob = await pdfRes.blob();
        const preview = await parseFileInBrowser(
          blob,
          sample.fileName,
          sample.department
        );
        if (preview.entries.length > 0 || !hasBackend) {
          setParseResult(buildLocalParsePayload(preview));
          return;
        }
      }

      if (hasBackend) {
        const res = await fetch('./api/parse-sample', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sampleId: sample.id }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error || 'Beispielplan konnte nicht ausgelesen werden.'
          );
        }
        setParseResult(data as ParseResponsePayload);
        return;
      }

      throw new Error('Beispiel-PDF konnte im Browser nicht geladen werden.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Fehler beim Auslesen des PDFs.'
      );
    } finally {
      setIsParsing(false);
      setParsingLabel('');
    }
  };

  const handleConfirmCommit = async () => {
    if (!parseResult) return;
    setIsCommitting(true);
    setErrorMsg(null);
    try {
      await onCommitPreview(parseResult.preview);
      setCommitSuccessMsg(
        `${parseResult.preview.departmentLabel} (${parseResult.preview.monthLabel}, v${parseResult.nextVersion}) wurde gespeichert und die ICS-Daten wurden aktualisiert.`
      );
      setParseResult(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Fehler beim Speichern des Plans.'
      );
    } finally {
      setIsCommitting(false);
    }
  };

  const handleRemovePreviewEntry = (entryIndex: number) => {
    if (!parseResult) return;
    const nextEntries = parseResult.preview.entries.filter(
      (_, i) => i !== entryIndex
    );
    setParseResult({
      ...parseResult,
      preview: {
        ...parseResult.preview,
        entries: nextEntries,
      },
    });
  };

  const visiblePreviewEntries = parseResult
    ? parseResult.preview.entries
        .map((entry, idx) => ({ entry, idx }))
        .filter(({ entry }) =>
          filterPreviewToDoctor
            ? entry.doctorNormalized.toLowerCase() ===
              selectedDoctor.toLowerCase()
            : true
        )
    : [];

  return (
    <div className="space-y-8">
      {/* Upload Dropzone Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Neuen Dienst- oder Stationsplan auslesen
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Unterstützt farbige PDFs, Handyfotos/Screenshots (JPG, PNG, WEBP), Word (.docx) sowie Excel/CSV (.xlsx, .xls, .csv).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor="dept-hint-select"
              className="text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              Plantyp:
            </label>
            <select
              id="dept-hint-select"
              value={departmentHint}
              onChange={(e) =>
                setDepartmentHint(e.target.value as DepartmentType | 'auto')
              }
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
            >
              <option value="auto">Automatisch erkennen</option>
              <option value="intensiv">Intensivstation (ITS)</option>
              <option value="kardiologie_dienst">
                Kardiologie Dienstplan (MED I)
              </option>
              <option value="kardiologie_station">
                Kardiologie Stationsbesetzung (MED I)
              </option>
            </select>
          </div>
        </div>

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
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
            isDragging
              ? 'border-teal-600 bg-teal-50/50'
              : 'border-slate-300 bg-slate-50/50 hover:border-slate-400'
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

          {isParsing ? (
            <div className="py-4 flex flex-col items-center gap-3">
              <Loader2 className="w-7 h-7 text-teal-700 animate-spin" />
              <p className="text-sm font-medium text-slate-900">
                {parsingLabel || 'Dienstplan wird analysiert...'}
              </p>
              <p className="text-xs text-slate-500">
                Spalten, Farben, Dienstkürzel und Kalenderwochen werden extrahiert.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-3 text-slate-400 mb-3">
                <FileText className="w-5 h-5" />
                <ImageIcon className="w-5 h-5" />
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-slate-900">
                Datei hier ablegen oder vom Gerät auswählen
              </p>
              <p className="mt-1 text-xs text-slate-500">
                PDF · JPG / PNG / WEBP (Foto) · DOCX · XLSX / XLS / CSV (bis 25 MB)
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Datei auswählen
              </button>
            </div>
          )}
        </div>

        <p className="mt-3 text-xs text-slate-500">
          Datenschutz: Ihre hochgeladenen Dienstpläne werden lokal im Browser auf Ihrem eigenen Gerät ausgelesen und nicht an externe Server übertragen.
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {commitSuccessMsg && (
          <div
            role="status"
            className="mt-4 p-4 rounded-lg border border-teal-200 bg-teal-50 text-sm text-teal-900 flex items-start gap-2.5"
          >
            <Check className="w-4 h-4 mt-0.5 shrink-0 text-teal-700" />
            <span>{commitSuccessMsg}</span>
          </div>
        )}
      </section>

      {/* Extracted Preview & Diff Review Panel */}
      {parseResult && (
        <section
          aria-label="Ausgelesene Vorschau prüfen"
          className="bg-white border border-teal-600 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs text-teal-700 font-medium">
                Ausgelesener Entwurf · Version {parseResult.nextVersion}
                {parseResult.existingVersion > 0
                  ? ` (Aktualisierung von v${parseResult.existingVersion})`
                  : ' (Erstimport)'}
              </p>
              <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                {parseResult.preview.departmentLabel} —{' '}
                {parseResult.preview.monthLabel}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Quelle: {parseResult.preview.fileName} ·{' '}
                {parseResult.preview.doctors.length} Personen ·{' '}
                {parseResult.preview.entries.length} Einträge erkannt
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setParseResult(null)}
                className="px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                Verwerfen
              </button>
              <button
                type="button"
                disabled={isCommitting}
                onClick={handleConfirmCommit}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
              >
                {isCommitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Plan speichern &amp; Kalender aktualisieren
              </button>
            </div>
          </div>

          {/* Automatic Diff Summary */}
          {parseResult.existingVersion > 0 && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold text-slate-800">
                Automatische Änderungserkennung (v{parseResult.existingVersion} → v
                {parseResult.nextVersion})
              </p>
              <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                Neu: {parseResult.diffSummary.added} · Geändert:{' '}
                {parseResult.diffSummary.modified} · Entfallen:{' '}
                {parseResult.diffSummary.removed} · Unverändert:{' '}
                {parseResult.diffSummary.unchanged}
              </p>
              {parseResult.detectedChanges.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-700 max-h-40 overflow-y-auto">
                  {parseResult.detectedChanges.slice(0, 12).map((chg) => (
                    <li key={chg.id} className="font-mono tabular-nums">
                      {chg.date} · {chg.doctorNormalized}:{' '}
                      {chg.changeType === 'added' && (
                        <span className="text-teal-700">
                          + Neu ({chg.newCode})
                        </span>
                      )}
                      {chg.changeType === 'modified' && (
                        <span className="text-amber-700">
                          {chg.oldCode} → {chg.newCode}
                        </span>
                      )}
                      {chg.changeType === 'removed' && (
                        <span className="text-red-700">
                          Entfallen ({chg.oldCode} · wird in .ics storniert)
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {parseResult.preview.warnings &&
            parseResult.preview.warnings.length > 0 && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">Hinweise aus der Erkennung:</p>
                {parseResult.preview.warnings.map((w, i) => (
                  <p key={i}>• {w}</p>
                ))}
              </div>
            )}

          {/* Filter Toggle */}
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-slate-600">
              Erkannte Schichten ({visiblePreviewEntries.length} angezeigt)
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={filterPreviewToDoctor}
                onChange={(e) => setFilterPreviewToDoctor(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              Nur Einträge für {selectedDoctor} anzeigen
            </label>
          </div>

          <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-slate-600">Datum</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-600">Person</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-600">Kürzel</th>
                  <th className="py-2.5 px-3 font-semibold text-slate-600">Bereich</th>
                  <th className="py-2.5 px-3 text-right font-semibold text-slate-600">
                    Aktion
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visiblePreviewEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 px-3 text-center text-slate-500"
                    >
                      Keine Einträge für {selectedDoctor} in diesem Plan gefunden.
                      Deaktivieren Sie den Filter oben, um alle Kollegen zu sehen.
                    </td>
                  </tr>
                ) : (
                  visiblePreviewEntries.slice(0, 120).map(({ entry, idx }) => (
                    <tr key={`${entry.date}-${entry.doctorNormalized}-${idx}`}>
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                        {entry.date}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900">
                        {entry.doctorNormalized}
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-teal-800">
                        {entry.code}
                      </td>
                      <td className="py-2 px-3 text-slate-500">
                        {entry.subArea || '—'}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemovePreviewEntry(idx)}
                          aria-label={`Eintrag ${entry.code} am ${entry.date} entfernen`}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Optional Attached Sample PDFs (only shown if configured) */}
      {attachedSamples.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Beispiel-PDFs (Live auslesen)
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Vorhandene Beispielpläne können direkt per Klick im Browser ausgelesen werden.
            </p>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {attachedSamples.map((sample) => {
              const loadedPlan = plans.find(
                (p) => p.fileName === sample.fileName
              );
              return (
                <div
                  key={sample.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {sample.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {sample.departmentLabel} · {sample.periodLabel} ·{' '}
                      {loadedPlan
                        ? `Geladen (v${loadedPlan.version})`
                        : 'Noch nicht importiert'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isParsing}
                    onClick={() => handleParseSample(sample)}
                    aria-label={`${loadedPlan ? 'Erneut auslesen' : 'PDF auslesen'}: ${sample.title}`}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    {loadedPlan ? 'Erneut auslesen' : 'PDF auslesen'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Stored Schedule Plans */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Aktive gespeicherte Dienstpläne ({plans.length})
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Wird ein Monat erneut hochgeladen, erkennt KlinikPlan geänderte oder entfallene Dienste automatisch und erhöht die ICS-Revisionsnummer.
            </p>
          </div>
          {plans.some((p) => p.sourceFormat === 'seed') && (
            <button
              type="button"
              onClick={onClearDemoPlans}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-center"
            >
              Demo-Pläne entfernen
            </button>
          )}
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Zeitraum</th>
                <th className="py-3 px-4">Abteilung</th>
                <th className="py-3 px-4">Version &amp; Quelle</th>
                <th className="py-3 px-4 text-right">Einträge</th>
                <th className="py-3 px-4 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {plans.map((plan) => (
                <tr key={plan.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                    {plan.monthLabel}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {DEPARTMENT_LABELS[plan.department]}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    <span className="font-mono font-semibold text-slate-800">
                      v{plan.version}
                    </span>{' '}
                    · {plan.fileName}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 text-right tabular-nums">
                    {plan.entries.length}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSimulateUpdate(plan)}
                        aria-label={`Änderung testen für ${plan.monthLabel} (${plan.departmentLabel})`}
                        title="Simuliert eine Planänderung (v+1) für die aktive Person, um Diff & Delta-ICS zu testen"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Änderung testen
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlan(plan.id)}
                        aria-label={`Dienstplan ${plan.monthLabel} löschen`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
