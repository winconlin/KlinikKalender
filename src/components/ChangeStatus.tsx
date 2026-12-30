import React from 'react';
import { CalendarEvent } from '../types/schedule';

/** Marks shifts that differ from the previously saved plan. Unchanged shifts show nothing. */
export function ChangeStatus({ event }: { event: CalendarEvent }) {
  if (event.status === 'CANCELLED') {
    return <span className="text-sm font-medium text-red-700">Entfallen</span>;
  }
  if (event.recentChange === 'modified') {
    return <span className="text-sm font-medium text-amber-800">Geändert</span>;
  }
  if (event.recentChange === 'added') {
    return <span className="text-sm font-medium text-teal-800">Neu</span>;
  }
  return null;
}
