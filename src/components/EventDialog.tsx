import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { CalendarEvent } from '../types/schedule';
import {
  buildGoogleCalendarQuickLink,
  buildOutlookWebDeepLink,
} from '../utils/shiftEngine';
import { formatDate, formatHours, formatSubArea } from '../utils/format';
import { ChangeStatus } from './ChangeStatus';
import { iconButton, secondaryButton } from './ui';

interface EventDialogProps {
  event: CalendarEvent;
  onClose: () => void;
}

export function EventDialog({ event, onClose }: EventDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const subArea = formatSubArea(event.subArea);
  const details: Array<[string, string]> = event.allDay
    ? [['Datum', `${formatDate(event.date)}, ganztägig`]]
    : [
        ['Beginn', `${formatDate(event.date)}, ${event.startTime}`],
        ['Ende', `${formatDate(event.endDate)}, ${event.endTime}`],
      ];
  if (event.durationHours > 0) {
    details.push(['Dauer', formatHours(event.durationHours)]);
  }
  if (event.location) {
    details.push(['Ort', event.location.replaceAll(' · ', ', ')]);
  }
  if (subArea) details.push(['Bereich', subArea]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        // The dialog element itself only receives clicks on its backdrop
        if (e.target === dialogRef.current) dialogRef.current.close();
      }}
      aria-labelledby="event-dialog-title"
      className="m-auto w-[26rem] max-w-[calc(100vw-2rem)] rounded-xl bg-white text-slate-900 backdrop:bg-slate-900/40"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2
            id="event-dialog-title"
            className="font-display text-xl font-semibold"
          >
            {event.label}
          </h2>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Schließen"
            className={`-mt-1 -mr-2 ${iconButton}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <ChangeStatus event={event} />

        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {details.map(([term, value]) => (
            <React.Fragment key={term}>
              <dt className="text-slate-500">{term}</dt>
              <dd className="tabular-nums">{value}</dd>
            </React.Fragment>
          ))}
        </dl>

        {event.status === 'CONFIRMED' && (
          <div className="mt-6 grid gap-2">
            <a
              href={buildGoogleCalendarQuickLink(event)}
              target="_blank"
              rel="noreferrer"
              className={secondaryButton}
            >
              In Google Kalender eintragen
            </a>
            <a
              href={buildOutlookWebDeepLink(event)}
              target="_blank"
              rel="noreferrer"
              className={secondaryButton}
            >
              In Outlook eintragen
            </a>
          </div>
        )}
      </div>
    </dialog>
  );
}
