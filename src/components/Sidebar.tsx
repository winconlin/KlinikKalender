import React from 'react';
import {
  Calendar,
  Download,
  FileUp,
  History,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ActiveTab, navigateToTab } from '../utils/urlState';
import { iconButton } from './ui';

interface SidebarProps {
  activeTab: ActiveTab;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const TAB_LABELS: Record<ActiveTab, string> = {
  calendar: 'Kalender',
  import: 'Dienstpläne',
  changes: 'Änderungen',
  export: 'Export',
  settings: 'Dienstzeiten',
};

const NAV_ITEMS: Array<{
  id: ActiveTab;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'calendar', icon: Calendar },
  { id: 'import', icon: FileUp },
  { id: 'changes', icon: History },
  { id: 'export', icon: Download },
  { id: 'settings', icon: SlidersHorizontal },
];

export function Sidebar({
  activeTab,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between pl-6 pr-3 h-16 shrink-0">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">
          KlinikPlan
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Navigation schließen"
          className={`lg:hidden ${iconButton}`}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav
        aria-label="Hauptnavigation"
        className="flex-1 px-3 py-2 space-y-1 overflow-y-auto"
      >
        {NAV_ITEMS.map(({ id, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                navigateToTab(id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 h-10 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {TAB_LABELS[id]}
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-56 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
          />
          <div className="relative w-72 max-w-[85vw] h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
