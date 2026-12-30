import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Menu, X } from 'lucide-react';
import {
  AppSettings,
  AppStoreState,
  DepartmentType,
  ParsedSchedulePreview,
  SchedulePlan,
  ShiftChangeRecord,
} from './types/schedule';
import { createInitialStoreState } from './data/seedPlans';
import { DEPARTMENT_SHORT_LABELS } from './data/defaultShiftRules';
import {
  diffSchedulePlans,
  filterChangedEvents,
  generateIcsContent,
  getAllKnownDoctors,
  resolveCalendarEventsForDoctor,
  slugifyForUid,
} from './utils/shiftEngine';
import { presetTabParam, useActiveTab } from './utils/urlState';
import { Sidebar, TAB_LABELS } from './components/Sidebar';
import { CalendarDashboard } from './components/CalendarDashboard';
import { PlanImportView } from './components/PlanImportView';
import { ChangeLogView } from './components/ChangeLogView';
import { IcsExportView } from './components/IcsExportView';
import { SettingsView } from './components/SettingsView';
import { card, fieldInput, iconButton, primaryButton } from './components/ui';

const LOCAL_STORAGE_KEY = 'klinikplan_state_backup_v3';

export default function App() {
  const [store, setStore] = useState<AppStoreState>(() =>
    createInitialStoreState()
  );
  const [hasBackend, setHasBackend] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const activeTab = useActiveTab();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Load persisted state from local Express backend, or seamlessly use browser localStorage on GitHub Pages
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('./api/state');
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (!cancelled && data.state) {
            setHasBackend(true);
            setStore(data.state);
            try {
              localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data.state));
            } catch {
              // ignore storage quota errors
            }
            return;
          }
        }
      } catch {
        // Static mode (GitHub Pages) — no Express backend present
      }

      if (!cancelled) {
        setHasBackend(false);
        try {
          const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
          if (cached) {
            const parsed = JSON.parse(cached) as AppStoreState;
            if (parsed && Array.isArray(parsed.plans) && parsed.settings?.shiftRules) {
              setStore(parsed);
            }
          }
        } catch {
          // keep initial seeded state
        }
      }
    })().finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistLocalBackup = (next: AppStoreState) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const knownDoctors = useMemo(
    () => getAllKnownDoctors(store.plans),
    [store.plans]
  );

  const doctorEvents = useMemo(
    () => resolveCalendarEventsForDoctor(store, store.selectedDoctor),
    [store]
  );

  const handleSelectDoctor = async (doctorName: string) => {
    const nextState: AppStoreState = { ...store, selectedDoctor: doctorName };
    setStore(nextState);
    persistLocalBackup(nextState);
    if (!hasBackend) return;
    try {
      const res = await fetch('./api/doctor', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedDoctor: doctorName }),
      });
      if (res.ok) {
        const data = await res.json();
        setStore(data.state);
        persistLocalBackup(data.state);
      }
    } catch {
      // local backup already saved
    }
  };

  const handleSaveSettings = async (nextSettings: AppSettings) => {
    const nextState: AppStoreState = { ...store, settings: nextSettings };
    setStore(nextState);
    persistLocalBackup(nextState);
    showToast('Dienstzeiten gespeichert');
    if (!hasBackend) return;
    try {
      const res = await fetch('./api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: nextSettings }),
      });
      if (res.ok) {
        const data = await res.json();
        setStore(data.state);
        persistLocalBackup(data.state);
      }
    } catch {
      // local backup already saved
    }
  };

  const announceCommit = (
    preview: ParsedSchedulePreview,
    newChanges: ShiftChangeRecord[]
  ) => {
    presetTabParam(
      'calendar',
      'monat',
      `${preview.year}-${String(preview.month).padStart(2, '0')}`
    );
    const name = `${DEPARTMENT_SHORT_LABELS[preview.department]}, ${preview.monthLabel}`;
    const count = newChanges.filter(
      (chg) =>
        chg.doctorNormalized.toLowerCase() ===
        store.selectedDoctor.toLowerCase()
    ).length;
    if (count === 0) showToast(`${name} gespeichert`);
    else if (count === 1) showToast(`${name} gespeichert, 1 Änderung`);
    else showToast(`${name} gespeichert, ${count} Änderungen`);
  };

  const handleCommitPreview = async (preview: ParsedSchedulePreview) => {
    if (hasBackend) {
      try {
        const res = await fetch('./api/plans/commit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preview }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          setStore(data.state);
          persistLocalBackup(data.state);
          announceCommit(
            preview,
            data.state.changes.slice(0, data.newChangesCount)
          );
          return;
        }
      } catch {
        // fall through to client-side commit
      }
    }

    // Pure client-side commit & automatic diffing (GitHub Pages / Offline mode)
    const existingIndex = store.plans.findIndex(
      (p) =>
        p.department === preview.department &&
        p.year === preview.year &&
        p.month === preview.month
    );
    const existingPlan =
      existingIndex >= 0 ? store.plans[existingIndex] : undefined;
    const nextVersion = existingPlan ? existingPlan.version + 1 : 1;
    const nowIso = new Date().toISOString();

    const committedPlan: SchedulePlan = {
      id: existingPlan
        ? existingPlan.id
        : `plan-${preview.department}-${preview.year}-${String(
            preview.month
          ).padStart(2, '0')}`,
      department: preview.department,
      departmentLabel: preview.departmentLabel,
      year: preview.year,
      month: preview.month,
      monthLabel: preview.monthLabel,
      version: nextVersion,
      planDateLabel: preview.planDateLabel,
      fileName: preview.fileName,
      importedAt: nowIso,
      sourceFormat: preview.sourceFormat,
      doctors: Array.from(
        new Set(preview.entries.map((e) => e.doctorNormalized))
      ).sort((a, b) => a.localeCompare(b, 'de')),
      entries: preview.entries,
    };

    const diff = diffSchedulePlans(
      existingPlan,
      committedPlan,
      store.uidSequences,
      store.cancelledEvents,
      store.settings.shiftRules,
      nowIso
    );

    const nextPlans = [...store.plans];
    if (existingIndex >= 0) {
      nextPlans[existingIndex] = committedPlan;
    } else {
      nextPlans.push(committedPlan);
    }

    const nextState: AppStoreState = {
      ...store,
      plans: nextPlans.sort((a, b) =>
        `${b.year}-${String(b.month).padStart(2, '0')}`.localeCompare(
          `${a.year}-${String(a.month).padStart(2, '0')}`
        )
      ),
      changes: [...diff.changes, ...store.changes].slice(0, 500),
      uidSequences: diff.nextUidSequences,
      cancelledEvents: diff.nextCancelledEvents,
    };

    setStore(nextState);
    persistLocalBackup(nextState);
    announceCommit(preview, diff.changes);
  };

  const handleDeletePlan = async (planId: string) => {
    if (hasBackend) {
      try {
        const res = await fetch(`./api/plans/${encodeURIComponent(planId)}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          const data = await res.json();
          setStore(data.state);
          persistLocalBackup(data.state);
          showToast('Dienstplan gelöscht');
          return;
        }
      } catch {
        // fall through to local delete
      }
    }

    const nextState: AppStoreState = {
      ...store,
      plans: store.plans.filter((p) => p.id !== planId),
    };
    setStore(nextState);
    persistLocalBackup(nextState);
    showToast('Dienstplan gelöscht');
  };

  const handleClearDemoPlans = async () => {
    const demoIds = store.plans
      .filter((p) => p.sourceFormat === 'seed')
      .map((p) => p.id);
    if (demoIds.length === 0) return;

    if (hasBackend) {
      for (const id of demoIds) {
        try {
          await fetch(`./api/plans/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          });
        } catch {
          // ignore
        }
      }
    }

    const nextState: AppStoreState = {
      ...store,
      plans: store.plans.filter((p) => p.sourceFormat !== 'seed'),
    };
    setStore(nextState);
    persistLocalBackup(nextState);
    showToast('Demo-Pläne gelöscht');
  };

  const triggerIcsDownload = (
    mode: 'full' | 'delta',
    dept: DepartmentType | 'all' = 'all'
  ) => {
    let list = resolveCalendarEventsForDoctor(store, store.selectedDoctor, {
      departmentFilter: dept,
    });
    if (mode === 'delta') {
      list = filterChangedEvents(list);
    }

    const icsContent = generateIcsContent(
      list,
      store.settings,
      store.selectedDoctor
    );
    const blob = new Blob([icsContent], {
      type: 'text/calendar;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const docSlug = slugifyForUid(store.selectedDoctor) || 'arzt';
    link.href = url;
    link.download = `KlinikPlan_${docSlug}${
      mode === 'delta' ? '_Aenderungen' : ''
    }.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`${link.download} heruntergeladen`);
  };

  return (
    <div className="min-h-screen flex">
      <Sidebar
        activeTab={activeTab}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 bg-slate-50">
          <div className="max-w-6xl mx-auto h-16 px-4 sm:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Navigation öffnen"
                className={`lg:hidden -ml-2 ${iconButton}`}
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="font-display font-semibold truncate">
                {TAB_LABELS[activeTab]}
              </h1>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {/* Shift times apply to everyone, so the person has no effect there */}
              {activeTab !== 'settings' && (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="doctor-select"
                    className="sr-only sm:not-sr-only text-sm text-slate-600"
                  >
                    Dienste von
                  </label>
                  <select
                    id="doctor-select"
                    value={store.selectedDoctor}
                    onChange={(e) => handleSelectDoctor(e.target.value)}
                    className={`max-w-36 sm:max-w-52 font-medium ${fieldInput}`}
                  >
                    {!knownDoctors.includes(store.selectedDoctor) && (
                      <option value={store.selectedDoctor}>
                        {store.selectedDoctor}
                      </option>
                    )}
                    {knownDoctors.map((doc) => (
                      <option key={doc} value={doc}>
                        {doc}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {activeTab === 'calendar' && doctorEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() => triggerIcsDownload('full')}
                  aria-label="Kalenderdatei herunterladen"
                  className={`${primaryButton} max-sm:w-9 max-sm:px-0`}
                >
                  <Download className="w-4 h-4" />
                  <span className="max-sm:hidden">
                    Kalenderdatei herunterladen
                  </span>
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-4 sm:px-8 pt-2 pb-8">
          {isLoading ? (
            <div className="space-y-4 animate-pulse" aria-busy="true">
              <div className="h-9 w-52 bg-slate-200/70 rounded-lg" />
              <div className={`h-[34rem] ${card}`} />
            </div>
          ) : (
            <>
              {activeTab === 'calendar' && (
                <CalendarDashboard
                  selectedDoctor={store.selectedDoctor}
                  events={doctorEvents}
                  plans={store.plans}
                />
              )}

              {activeTab === 'import' && (
                <PlanImportView
                  selectedDoctor={store.selectedDoctor}
                  plans={store.plans}
                  hasBackend={hasBackend}
                  uidSequences={store.uidSequences}
                  cancelledEvents={store.cancelledEvents}
                  shiftRules={store.settings.shiftRules}
                  onCommitPreview={handleCommitPreview}
                  onDeletePlan={handleDeletePlan}
                  onClearDemoPlans={handleClearDemoPlans}
                />
              )}

              {activeTab === 'changes' && (
                <ChangeLogView
                  selectedDoctor={store.selectedDoctor}
                  changes={store.changes}
                  onDownloadChanges={() => triggerIcsDownload('delta')}
                />
              )}

              {activeTab === 'export' && (
                <IcsExportView
                  selectedDoctor={store.selectedDoctor}
                  events={doctorEvents}
                  plans={store.plans}
                  hasBackend={hasBackend}
                  onDownload={triggerIcsDownload}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  settings={store.settings}
                  onSaveSettings={handleSaveSettings}
                />
              )}
            </>
          )}
        </main>
      </div>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] flex items-center gap-3 pl-4 pr-2 py-2 text-sm bg-slate-900 text-white rounded-lg"
        >
          {toastMessage}
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Meldung schließen"
            className="p-1 rounded-md text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
