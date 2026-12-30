import React from 'react';
import { Download } from 'lucide-react';
import { ShiftChangeRecord } from '../types/schedule';
import { navigateToTab, useUrlOption } from '../utils/urlState';
import { ChangeTable } from './ChangeTable';
import { SegmentedControl, card, primaryButton } from './ui';

interface ChangeLogViewProps {
  selectedDoctor: string;
  changes: ShiftChangeRecord[];
  onDownloadChanges: () => void;
}

export function ChangeLogView({
  selectedDoctor,
  changes,
  onDownloadChanges,
}: ChangeLogViewProps) {
  const [person, setPerson] = useUrlOption(
    'person',
    ['ich', 'alle'] as const,
    'ich',
  );
  const ownChanges = changes.filter(
    (chg) =>
      chg.doctorNormalized.toLowerCase() === selectedDoctor.toLowerCase(),
  );
  // The file only ever contains the shifts of the selected person
  const canDownload = person === 'ich' && ownChanges.length > 0;
  const visibleChanges = person === 'alle' ? changes : ownChanges;

  if (changes.length === 0) {
    return (
      <section className={`${card} px-6 py-16 text-center`}>
        <h2 className="font-display text-lg font-semibold">
          Noch keine Änderungen
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Laden Sie die neue Version eines gespeicherten Dienstplans hoch, um
          geänderte Dienste hier zu sehen.
        </p>
        <button
          type="button"
          onClick={() => navigateToTab('import')}
          className={`mt-5 ${primaryButton}`}
        >
          Dienstplan hochladen
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label="Person"
          options={[
            ['ich', selectedDoctor],
            ['alle', 'Alle Personen'],
          ]}
          value={person}
          onChange={setPerson}
        />
        {canDownload && (
          <button
            type="button"
            onClick={onDownloadChanges}
            className={primaryButton}
          >
            <Download className="w-4 h-4" />
            Änderungen herunterladen
          </button>
        )}
      </div>

      {canDownload && (
        <p className="text-sm text-slate-600">
          Importieren Sie die heruntergeladene Datei in denselben Kalender wie
          zuvor. Geänderte Dienste werden dort aktualisiert.
        </p>
      )}

      <section
        className={`${card} px-4 sm:px-6 py-4 overflow-x-auto scrollbar-none`}
      >
        {visibleChanges.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-600">
            Keine Änderungen für {selectedDoctor}
          </p>
        ) : (
          <ChangeTable
            key={person}
            changes={visibleChanges}
            showPerson={person === 'alle'}
          />
        )}
      </section>
    </div>
  );
}
