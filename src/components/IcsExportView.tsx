import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { CalendarEvent, DepartmentType, SchedulePlan } from '../types/schedule';
import { getDepartmentOptions } from '../data/defaultShiftRules';
import { filterChangedEvents, slugifyForUid } from '../utils/shiftEngine';
import { navigateToTab, useUrlOption } from '../utils/urlState';
import {
  SegmentedControl,
  card,
  fieldInput,
  fieldLabel,
  primaryButton,
  secondaryButton,
} from './ui';

interface IcsExportViewProps {
  selectedDoctor: string;
  events: CalendarEvent[];
  plans: SchedulePlan[];
  hasBackend: boolean;
  onDownload: (
    mode: 'full' | 'delta',
    department: DepartmentType | 'all',
  ) => void;
}

interface Guide {
  label: string;
  /** Steps to follow in order, as opposed to one entry per device */
  ordered: boolean;
  items: string[];
}

const GUIDES = {
  apple: {
    label: 'Apple',
    ordered: false,
    items: [
      'iPhone und iPad: Öffnen Sie die Kalenderdatei in Safari und tippen Sie auf „Alle hinzufügen“.',
      'Mac: Öffnen Sie die Kalenderdatei mit einem Doppelklick und wählen Sie den Zielkalender aus.',
    ],
  },
  android: {
    label: 'Android',
    ordered: true,
    items: [
      'Tippen Sie in den Downloads auf die Kalenderdatei.',
      'Wählen Sie Ihre Kalender-App aus, zum Beispiel Samsung Kalender. Für Google Kalender gilt die Anleitung „Google“.',
    ],
  },
  google: {
    label: 'Google',
    ordered: true,
    items: [
      'Öffnen Sie calendar.google.com am Computer.',
      'Klicken Sie auf das Zahnrad, dann auf „Einstellungen“ und „Importieren & Exportieren“.',
      'Wählen Sie die Kalenderdatei und den Zielkalender aus und klicken Sie auf „Importieren“.',
    ],
  },
  outlook: {
    label: 'Outlook',
    ordered: false,
    items: [
      'Windows und Mac: Öffnen Sie die Kalenderdatei mit einem Doppelklick.',
      'Browser: Klicken Sie im Kalender auf „Kalender hinzufügen“ und dann auf „Aus Datei hochladen“.',
    ],
  },
} satisfies Record<string, Guide>;

type GuidePlatform = keyof typeof GUIDES;
const GUIDE_IDS = Object.keys(GUIDES) as GuidePlatform[];
const GUIDE_OPTIONS = GUIDE_IDS.map((id) => [id, GUIDES[id].label] as const);

export function IcsExportView({
  selectedDoctor,
  events,
  plans,
  hasBackend,
  onDownload,
}: IcsExportViewProps) {
  const departmentOptions = getDepartmentOptions(plans);
  const [department, setDepartment] = useUrlOption<DepartmentType | 'all'>(
    'abteilung',
    departmentOptions.map(([value]) => value),
    'all',
  );
  const hasChanges = filterChangedEvents(events).length > 0;
  const [scope, setScope] = useUrlOption(
    'umfang',
    hasChanges ? (['alle', 'aenderungen'] as const) : (['alle'] as const),
    'alle',
  );
  const [guide, setGuide] = useUrlOption('anleitung', GUIDE_IDS, 'apple');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const GuideList = GUIDES[guide].ordered ? 'ol' : 'ul';

  const mode = scope === 'aenderungen' ? 'delta' : 'full';
  const departmentEvents = events.filter(
    (ev) => department === 'all' || ev.department === department,
  );
  const isEmpty =
    (mode === 'delta'
      ? filterChangedEvents(departmentEvents)
      : departmentEvents
    ).length === 0;

  const feedParams = new URLSearchParams();
  if (department !== 'all') feedParams.set('department', department);
  const feedQuery = feedParams.toString();
  const feedUrl = `${window.location.origin}/api/feed/${
    slugifyForUid(selectedDoctor) || 'arzt'
  }.ics${feedQuery ? `?${feedQuery}` : ''}`;

  const handleCopyFeedUrl = async () => {
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  if (events.length === 0) {
    return (
      <section className={`${card} px-6 py-16 text-center`}>
        <h2 className="font-display text-lg font-semibold">
          Keine Dienste für {selectedDoctor}
        </h2>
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
    <div className="space-y-6">
      <section className={`${card} p-6`}>
        <h2 className="font-display text-lg font-semibold">
          Kalenderdatei für {selectedDoctor}
        </h2>
        <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-4">
          {departmentOptions.length > 2 && (
            <div className="min-w-0">
              <p className={fieldLabel}>Abteilung</p>
              <SegmentedControl
                label="Abteilung"
                options={departmentOptions}
                value={department}
                onChange={setDepartment}
              />
            </div>
          )}
          {hasChanges && (
            <div className="min-w-0">
              <p className={fieldLabel}>Dienste</p>
              <SegmentedControl
                label="Dienste"
                options={[
                  ['alle', 'Alle'],
                  ['aenderungen', 'Nur Änderungen'],
                ]}
                value={scope}
                onChange={setScope}
              />
            </div>
          )}
          <button
            type="button"
            disabled={isEmpty}
            onClick={() => onDownload(mode, department)}
            className={primaryButton}
          >
            <Download className="w-4 h-4" />
            Kalenderdatei herunterladen
          </button>
        </div>
        {isEmpty && (
          <p className="mt-4 text-sm text-slate-600">
            Für diese Auswahl gibt es keine Dienste.
          </p>
        )}
      </section>

      {hasBackend && (
        <section className={`${card} p-6`}>
          <label
            htmlFor="feed-url"
            className="font-display text-lg font-semibold"
          >
            Kalender abonnieren
          </label>
          <p className="mt-1 text-sm text-slate-600">
            Ihre Kalender-App übernimmt neue und geänderte Dienste über diesen
            Link automatisch.
          </p>
          <div className="mt-4 flex items-center gap-2">
            <input
              id="feed-url"
              type="text"
              readOnly
              value={feedUrl}
              onFocus={(e) => e.target.select()}
              className={`flex-1 min-w-0 font-mono ${fieldInput}`}
            />
            <button
              type="button"
              onClick={handleCopyFeedUrl}
              className={`w-36 ${secondaryButton}`}
            >
              {copiedUrl ? (
                <Check className="w-4 h-4" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              {copiedUrl ? 'Kopiert' : 'Link kopieren'}
            </button>
          </div>
        </section>
      )}

      <section className={`${card} p-6`}>
        <h2 className="font-display text-lg font-semibold">
          In den Kalender importieren
        </h2>
        <div className="mt-4">
          <SegmentedControl
            label="Kalender-App"
            options={GUIDE_OPTIONS}
            value={guide}
            onChange={setGuide}
          />
        </div>
        <GuideList
          className={`mt-4 pl-5 space-y-2 text-sm text-slate-700 ${
            GUIDES[guide].ordered ? 'list-decimal' : 'list-disc'
          }`}
        >
          {GUIDES[guide].items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </GuideList>
      </section>
    </div>
  );
}
