import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Link2,
} from 'lucide-react';
import {
  AppSettings,
  CalendarEvent,
  DepartmentType,
} from '../types/schedule';
import { generateIcsContent, slugifyForUid } from '../utils/shiftEngine';

interface IcsExportViewProps {
  selectedDoctor: string;
  events: CalendarEvent[];
  settings: AppSettings;
  hasBackend: boolean;
  onTriggerDownload: (
    mode: 'full' | 'delta',
    department: DepartmentType | 'all'
  ) => void;
}

type GuidePlatform = 'outlook' | 'google' | 'apple' | 'android';

export function IcsExportView({
  selectedDoctor,
  events,
  settings,
  hasBackend,
  onTriggerDownload,
}: IcsExportViewProps) {
  const [exportDept, setExportDept] = useState<DepartmentType | 'all'>('all');
  const [exportMode, setExportMode] = useState<'full' | 'delta'>('full');
  const [guidePlatform, setGuidePlatform] = useState<GuidePlatform>('outlook');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showRawPreview, setShowRawPreview] = useState(false);

  const filteredEvents = useMemo(() => {
    let list = events.filter((ev) =>
      exportDept === 'all' ? true : ev.department === exportDept
    );
    if (exportMode === 'delta') {
      list = list.filter(
        (ev) =>
          ev.status === 'CANCELLED' ||
          ev.recentChange !== undefined ||
          ev.sequence > 0
      );
    }
    return list;
  }, [events, exportDept, exportMode]);

  const confirmedCount = filteredEvents.filter(
    (e) => e.status === 'CONFIRMED'
  ).length;
  const overnightCount = filteredEvents.filter(
    (e) => e.status === 'CONFIRMED' && e.spansMidnight
  ).length;
  const cancelledCount = filteredEvents.filter(
    (e) => e.status === 'CANCELLED'
  ).length;

  const doctorSlug = slugifyForUid(selectedDoctor) || 'arzt';
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const queryParams = new URLSearchParams();
  if (exportDept !== 'all') queryParams.set('department', exportDept);
  if (exportMode === 'delta') queryParams.set('mode', 'delta');
  const qs = queryParams.toString();
  const feedUrl = `${origin}/api/feed/${doctorSlug}.ics${qs ? `?${qs}` : ''}`;

  const rawIcsPreview = useMemo(() => {
    if (!showRawPreview) return '';
    return generateIcsContent(filteredEvents, settings, selectedDoctor);
  }, [showRawPreview, filteredEvents, settings, selectedDoctor]);

  const handleCopyFeedUrl = async () => {
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Primary ICS / iCal File Download Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              ICS / iCal-Kalenderdatei erstellen ({selectedDoctor})
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Erstellt eine standardkonforme RFC 5545 Kalenderdatei (.ics) mit deutscher Zeitzone (Europe/Berlin), korrekten Über-Mitternacht-Endzeiten, Erinnerungen sowie stabilen Event-IDs (UID &amp; SEQUENCE) für automatische Aktualisierungen beim Re-Import.
            </p>
          </div>

          <button
            type="button"
            disabled={filteredEvents.length === 0}
            onClick={() => onTriggerDownload(exportMode, exportDept)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            {exportMode === 'delta'
              ? 'Delta-Datei (.ics) herunterladen'
              : 'Kalenderdatei (.ics) herunterladen'}
          </button>
        </div>

        {/* Export Configuration Controls */}
        <div className="mt-6 pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Abteilungsumfang
            </label>
            <div
              role="group"
              aria-label="Abteilungsumfang für Export"
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
            >
              {(
                [
                  ['all', 'Alle Abteilungen'],
                  ['intensiv', 'Intensivstation'],
                  ['kardiologie_dienst', 'MED I Dienst'],
                  ['kardiologie_station', 'MED I Station'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setExportDept(val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    exportDept === val
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Export-Modus
            </label>
            <div
              role="group"
              aria-label="Export-Modus wählen"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
            >
              <button
                type="button"
                onClick={() => setExportMode('full')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  exportMode === 'full'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Vollständiger Kalender
              </button>
              <button
                type="button"
                onClick={() => setExportMode('delta')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  exportMode === 'delta'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nur Änderungen &amp; Stornos (Delta)
              </button>
            </div>
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 font-mono tabular-nums">
          <span>
            Bestätigte Dienste:{' '}
            <strong className="text-slate-900">{confirmedCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Über Mitternacht (+1 Tag):{' '}
            <strong className="text-slate-900">{overnightCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Stornierungen (CANCELLED):{' '}
            <strong className="text-slate-900">{cancelledCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>Zeitzone: {settings.timezone}</span>
        </div>
      </section>

      {/* Live Local ICS Subscription URL (when Express server runs) or Static Browser Info */}
      {hasBackend ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Link2 className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Lokaler ICS-Abonnement-Link (für automatische Synchronisierung)
              </h3>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Outlook, Apple Kalender und Google Kalender können diese URL als externen iCal-Kalender abonnieren. Sobald Sie hier einen geänderten Dienstplan hochladen, liefert derselbe Link automatisch die aktualisierten Termine und Stornierungen aus.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              readOnly
              aria-label="ICS Abonnement URL"
              value={feedUrl}
              className="flex-1 px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            />
            <button
              type="button"
              onClick={handleCopyFeedUrl}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-700" />
                  Kopiert
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  URL kopieren
                </>
              )}
            </button>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Direktbetrieb im Browser (GitHub Pages)
          </h3>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            KlinikPlan läuft vollständig statisch in Ihrem Browser — Ihre Dienstpläne und Einstellungen bleiben lokal auf Ihrem Gerät gespeichert und werden an keinen externen Server gesendet. Laden Sie einfach die erzeugte <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">.ics</code>-Datei (oder Delta-Datei bei Planänderungen) herunter und importieren Sie sie direkt in Outlook, Apple Kalender oder Google Kalender.
          </p>
        </section>
      )}

      {/* Platform Import & Update Guides */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Import- &amp; Synchronisierungsanleitung
          </h3>
          <div
            role="tablist"
            aria-label="Kalender-Plattform wählen"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
          >
            {(
              [
                ['outlook', 'Outlook'],
                ['apple', 'iPhone / Mac'],
                ['google', 'Google (.ics)'],
                ['android', 'Android'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={guidePlatform === id}
                type="button"
                onClick={() => setGuidePlatform(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  guidePlatform === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="text-sm text-slate-700 space-y-2.5 pt-2">
          {guidePlatform === 'outlook' && (
            <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700">
              <li>
                <strong>Datei-Import (Desktop &amp; Web):</strong> Laden Sie oben die{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  .ics
                </code>
                -Datei herunter und öffnen Sie sie per Doppelklick in Outlook oder unter{' '}
                <em>Kalender hinzufügen → Aus Datei hochladen</em>.
              </li>
              <li>
                <strong>Bei Planänderungen:</strong> Laden Sie einfach die neue{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  .ics
                </code>
                -Datei (oder Delta-Datei) erneut in denselben Kalender. Durch die identische{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  UID
                </code>{' '}
                und erhöhte{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  SEQUENCE
                </code>{' '}
                aktualisiert Outlook bestehende Dienste statt Duplikate anzulegen.
              </li>
              <li>
                <strong>Abo-Synchronisierung:</strong> In Outlook Web unter{' '}
                <em>Kalender hinzufügen → Aus dem Web abonnieren</em> die obige ICS-URL einfügen (erreichbar im lokalen Netzwerk/Server).
              </li>
            </ol>
          )}

          {guidePlatform === 'apple' && (
            <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700">
              <li>
                <strong>iPhone / iPad:</strong> Laden Sie die{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  .ics
                </code>
                -Datei in Safari herunter oder senden Sie sie per AirDrop — iOS bietet direkt <em>Alle hinzufügen</em> an.
              </li>
              <li>
                <strong>Mac Kalender:</strong> Datei doppelt anklicken und einen eigenen Kalender (z. B. „Klinik Dienste“) auswählen, damit Dienstpläne sauber von Privatterminen getrennt bleiben.
              </li>
              <li>
                <strong>Automatische Aktualisierung:</strong> Bei erneutem Import einer korrigierten Datei überschreibt Apple Kalender geänderte Schichten anhand der stabilen UID.
              </li>
            </ol>
          )}

          {guidePlatform === 'google' && (
            <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700">
              <li>
                Öffnen Sie Google Kalender im Browser (ohne Account-Verknüpfung in dieser App nötig) → Zahnrad →{' '}
                <em>Einstellungen → Importieren &amp; Exportieren</em>.
              </li>
              <li>
                Wählen Sie die heruntergeladene{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  .ics
                </code>
                -Datei aus und wählen Sie Ihren Zielkalender (empfohlen: separater Kalender „Dienstplan“).
              </li>
              <li>
                Alternativ unter <em>Weitere Kalender → + → Per URL</em> die ICS-Abonnement-URL eintragen, wenn KlinikPlan auf einem erreichbaren Server läuft.
              </li>
            </ol>
          )}

          {guidePlatform === 'android' && (
            <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700">
              <li>
                Laden Sie die{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                  .ics
                </code>
                -Datei direkt auf Ihr Smartphone herunter und tippen Sie in den Downloads auf die Datei.
              </li>
              <li>
                Wählen Sie Ihre Kalender-App (z. B. Samsung Kalender, Outlook App oder ICSx⁵ für lokale Webcal-Abos) zum Importieren aus.
              </li>
            </ol>
          )}
        </div>
      </section>

      {/* Inspectable Raw RFC 5545 ICS Preview */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileCode2 className="w-4 h-4 text-slate-500" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              RFC 5545 Vorschau (.ics Inhalt prüfen)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowRawPreview((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            {showRawPreview ? 'Vorschau ausblenden' : 'ICS-Code anzeigen'}
          </button>
        </div>

        {showRawPreview && (
          <pre
            data-testid="ics-raw-preview"
            className="mt-4 p-4 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto max-h-96 leading-relaxed"
          >
            {rawIcsPreview || 'Keine Einträge für die aktuelle Auswahl.'}
          </pre>
        )}
      </section>
    </div>
  );
}
