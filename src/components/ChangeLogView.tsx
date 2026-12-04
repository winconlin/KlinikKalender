import React, { useMemo, useState } from 'react';
import { Download, History } from 'lucide-react';
import { ChangeType, ShiftChangeRecord } from '../types/schedule';
import { DEPARTMENT_SHORT_LABELS } from '../data/defaultShiftRules';

interface ChangeLogViewProps {
  selectedDoctor: string;
  changes: ShiftChangeRecord[];
  onDownloadDeltaIcs: () => void;
  onNavigateImport: () => void;
}

export function ChangeLogView({
  selectedDoctor,
  changes,
  onDownloadDeltaIcs,
  onNavigateImport,
}: ChangeLogViewProps) {
  const [onlyMyChanges, setOnlyMyChanges] = useState(true);
  const [typeFilter, setTypeFilter] = useState<ChangeType | 'all'>('all');

  const filtered = useMemo(() => {
    return changes.filter((chg) => {
      if (
        onlyMyChanges &&
        chg.doctorNormalized.toLowerCase() !== selectedDoctor.toLowerCase()
      ) {
        return false;
      }
      if (typeFilter !== 'all' && chg.changeType !== typeFilter) return false;
      return true;
    });
  }, [changes, onlyMyChanges, selectedDoctor, typeFilter]);

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Automatische Änderungserkennung
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Jede Abweichung beim erneuten Hochladen eines Monatsplans erhält automatisch eine höhere ICS-Revisionsnummer (SEQUENCE) — entfallene Dienste werden als CANCELLED markiert.
          </p>
        </div>

        <button
          type="button"
          disabled={filtered.length === 0}
          onClick={onDownloadDeltaIcs}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 self-start md:self-center"
        >
          <Download className="w-4 h-4" />
          Änderungen als Delta-.ics laden
        </button>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div
          role="group"
          aria-label="Änderungsart filtern"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {(
            [
              ['all', 'Alle'],
              ['modified', 'Geändert'],
              ['added', 'Neu'],
              ['removed', 'Entfallen'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTypeFilter(val)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                typeFilter === val
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={onlyMyChanges}
            onChange={(e) => setOnlyMyChanges(e.target.checked)}
            className="rounded border-slate-300 text-teal-700"
          />
          Nur Änderungen für {selectedDoctor}
        </label>
      </section>

      {filtered.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <History className="w-7 h-7 text-slate-300 mx-auto" />
          <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
            Noch keine Planänderungen protokolliert
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Sobald Sie eine aktualisierte Version eines bereits vorhandenen Monatsplans importieren (oder im Import-Bereich „Änderung testen“ klicken), erscheinen hier alle erkannten Dienstwechsel.
          </p>
          <button
            type="button"
            onClick={onNavigateImport}
            className="mt-5 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            Zu Pläne &amp; Import wechseln
          </button>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Datum</th>
                  <th className="py-3 px-4">Person</th>
                  <th className="py-3 px-4">Abteilung</th>
                  <th className="py-3 px-4">Änderung</th>
                  <th className="py-3 px-4">Vorher → Nachher</th>
                  <th className="py-3 px-4 text-right">Version / SEQ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((chg) => (
                  <tr key={chg.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {chg.date}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {chg.doctorNormalized}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {DEPARTMENT_SHORT_LABELS[chg.department]}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                      {chg.changeType === 'modified' && (
                        <span className="text-amber-700">Geändert</span>
                      )}
                      {chg.changeType === 'added' && (
                        <span className="text-teal-700">Neu hinzugefügt</span>
                      )}
                      {chg.changeType === 'removed' && (
                        <span className="text-red-700">Entfallen (Storno)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-800">
                      {chg.changeType === 'modified' && (
                        <span>
                          <span className="line-through text-slate-400">
                            {chg.oldCode}
                          </span>{' '}
                          →{' '}
                          <span className="font-semibold text-slate-900">
                            {chg.newCode}
                          </span>
                        </span>
                      )}
                      {chg.changeType === 'added' && (
                        <span className="text-teal-800 font-semibold">
                          + {chg.newCode} ({chg.newLabel})
                        </span>
                      )}
                      {chg.changeType === 'removed' && (
                        <span className="text-red-700 line-through">
                          {chg.oldCode} ({chg.oldLabel})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 text-right tabular-nums whitespace-nowrap">
                      v{chg.fromVersion}→v{chg.toVersion} · SEQ {chg.sequence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
