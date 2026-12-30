import React, { useState } from 'react';
import { ShiftChangeRecord } from '../types/schedule';
import { formatShortDate } from '../utils/format';
import { secondaryButton } from './ui';

const MAX_COLLAPSED_ROWS = 15;

const CHANGE_LABELS = {
  added: ['Neu', 'text-teal-800'],
  modified: ['Geändert', 'text-amber-800'],
  removed: ['Entfallen', 'text-red-700'],
} as const;

interface ChangeTableProps {
  changes: ShiftChangeRecord[];
  showPerson: boolean;
}

export function ChangeTable({ changes, showPerson }: ChangeTableProps) {
  const [showAll, setShowAll] = useState(false);
  // Latest upload first, and chronological within one upload
  const sorted = [...changes].sort(
    (a, b) =>
      b.detectedAt.localeCompare(a.detectedAt) || a.date.localeCompare(b.date),
  );
  const visible = showAll ? sorted : sorted.slice(0, MAX_COLLAPSED_ROWS);

  return (
    <>
      <table className="w-full text-left text-sm">
        <thead className="text-slate-500">
          <tr>
            <th className="py-2 pr-3 sm:pr-6 font-normal">Datum</th>
            {showPerson && (
              <th className="py-2 pr-3 sm:pr-6 font-normal max-sm:hidden">
                Person
              </th>
            )}
            <th className="py-2 pr-3 sm:pr-6 font-normal">Änderung</th>
            <th className="py-2 w-full font-normal">Dienst</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {visible.map((chg) => {
            const [label, color] = CHANGE_LABELS[chg.changeType];
            const oldLabel = chg.oldLabel ?? chg.oldCode;
            const newLabel = chg.newLabel ?? chg.newCode;
            return (
              <tr key={chg.id}>
                <td className="h-10 pr-3 sm:pr-6 tabular-nums whitespace-nowrap">
                  {formatShortDate(chg.date)}
                </td>
                {showPerson && (
                  <td className="pr-3 sm:pr-6 whitespace-nowrap max-sm:hidden">
                    {chg.doctorNormalized}
                  </td>
                )}
                <td className={`pr-3 sm:pr-6 whitespace-nowrap ${color}`}>
                  {label}
                </td>
                <td className="py-2">
                  {oldLabel && oldLabel !== newLabel && (
                    <del className="mr-3 text-slate-500">{oldLabel}</del>
                  )}
                  {newLabel}
                  {showPerson && (
                    <span className="block sm:hidden text-slate-500">
                      {chg.doctorNormalized}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {changes.length > visible.length && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className={`mt-3 ${secondaryButton}`}
        >
          Alle {changes.length} Änderungen anzeigen
        </button>
      )}
    </>
  );
}
