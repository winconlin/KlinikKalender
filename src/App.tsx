import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Menu, UserCheck } from 'lucide-react';
import {
  AppSettings,
  AppStoreState,
  AttachedSampleFile,
  DepartmentType,
  ParsedSchedulePreview,
  SchedulePlan,
} from './types/schedule';
import {
  ATTACHED_SAMPLE_FILES,
  createInitialStoreState,
} from './data/seedPlans';
import {
  diffSchedulePlans,
  generateIcsContent,
  getAllKnownDoctors,
  resolveCalendarEventsForDoctor,
  slugifyForUid,
} from './utils/shiftEngine';
import { ActiveTab, Sidebar } from './components/Sidebar';
import { CalendarDashboard } from './components/CalendarDashboard';
import { PlanImportView } from './components/PlanImportView';
import { ChangeLogView } from './components/ChangeLogView';
import { IcsExportView } from './components/IcsExportView';
import { SettingsView } from './components/SettingsView';

const LOCAL_STORAGE_KEY = 'klinikplan_state_backup_v3';

const TAB_TITLES: Record<ActiveTab, string> = {
  calendar: 'Kalender & Dienste',
  import: 'Pläne & Import',
  changes: 'Änderungsprotokoll',
  export: 'ICS / iCal Export',
  settings: 'Dienstzeiten',
};

export default function App() {
  const [store, setStore] = useState<AppStoreState>(() =>
    createInitialStoreState()
  );
  const [attachedSamples, setAttachedSamples] = useState<AttachedSampleFile[]>(
    ATTACHED_SAMPLE_FILES
  );
  const [hasBackend, setHasBackend] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('calendar');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Calendar view state (defaults to July 2026 where both MED I Dienstplan + Stationsbesetzung are loaded)
  const [activeYear, setActiveYear] = useState<number>(2026);
  const [activeMonth, setActiveMonth] = useState<number>(7);
  const [departmentFilter, setDepartmentFilter] = useState<
    DepartmentType | 'all'
  >('all');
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
            if (Array.isArray(data.attachedSamples)) {
              setAttachedSamples(data.attachedSamples);
            }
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

  const resolvedEvents = useMemo(
    () =>
      resolveCalendarEventsForDoctor(store, store.selectedDoctor, {
        departmentFilter,
      }),
    [store, departmentFilter]
  );

  const allDoctorEvents = useMemo(
    () =>
      resolveCalendarEventsForDoctor(store, store.selectedDoctor, {
        departmentFilter: 'all',
      }),
    [store]
  );

  const changesForDoctorCount = useMemo(
    () =>
      store.changes.filter(
        (c) =>
          c.doctorNormalized.toLowerCase() ===
          store.selectedDoctor.toLowerCase()
      ).length,
    [store.changes, store.selectedDoctor]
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
          setActiveYear(preview.year);
          setActiveMonth(preview.month);
          if (data.newChangesCount > 0) {
            showToast(
              `${preview.monthLabel} gespeichert — ${data.newChangesCount} Planänderung(en) automatisch erkannt.`
            );
          } else {
            showToast(
              `${preview.departmentLabel} (${preview.monthLabel}) gespeichert.`
            );
          }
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
    setActiveYear(preview.year);
    setActiveMonth(preview.month);
    if (diff.changes.length > 0) {
      showToast(
        `${preview.monthLabel} gespeichert — ${diff.changes.length} Planänderung(en) automatisch erkannt.`
      );
    } else {
      showToast(`${preview.departmentLabel} (${preview.monthLabel}) gespeichert.`);
    }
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
          showToast('Dienstplan wurde entfernt.');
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
    showToast('Dienstplan wurde entfernt.');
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
    showToast('Alle Demo-Pläne wurden entfernt.');
  };

  /**
   * Simulates a realistic v+1 revision of an existing schedule for the currently
   * selected doctor (swapping one shift, removing one shift, adding one shift)
   * so the doctor can immediately experience automatic diff detection & Delta-ICS.
   */
  const handleSimulateUpdate = async (plan: SchedulePlan) => {
    const doctorNorm = store.selectedDoctor;
    const doctorEntries = plan.entries.filter(
      (e) => e.doctorNormalized.toLowerCase() === doctorNorm.toLowerCase()
    );

    const clonedEntries = plan.entries.map((e) => ({ ...e }));

    if (doctorEntries.length >= 2) {
      // Modify the first shift code & remove the second shift for this doctor
      const firstTarget = doctorEntries[0];
      const secondTarget = doctorEntries[1];

      const idx1 = clonedEntries.findIndex(
        (e) =>
          e.date === firstTarget.date &&
          e.doctorNormalized === firstTarget.doctorNormalized &&
          e.code === firstTarget.code
      );
      if (idx1 >= 0) {
        if (plan.department === 'intensiv') {
          clonedEntries[idx1].code =
            clonedEntries[idx1].code === 'Sost' ? 'Nost' : 'Sost';
        } else if (plan.department === 'kardiologie_dienst') {
          clonedEntries[idx1].code =
            clonedEntries[idx1].code === 'Hausdienst'
              ? 'Visite'
              : 'Hausdienst';
        } else {
          clonedEntries[idx1].code =
            clonedEntries[idx1].code === 'CPU' ? 'HKL' : 'CPU';
        }
      }

      const idx2 = clonedEntries.findIndex(
        (e) =>
          e.date === secondTarget.date &&
          e.doctorNormalized === secondTarget.doctorNormalized &&
          e.code === secondTarget.code
      );
      if (idx2 >= 0) {
        clonedEntries.splice(idx2, 1);
      }
    } else {
      // Add a new shift on day 15 if the doctor had fewer than 2 entries in this plan
      const mm = String(plan.month).padStart(2, '0');
      clonedEntries.push({
        date: `${plan.year}-${mm}-15`,
        doctorRaw: doctorNorm,
        doctorNormalized: doctorNorm,
        code:
          plan.department === 'intensiv'
            ? 'Nost'
            : plan.department === 'kardiologie_dienst'
            ? 'Hausdienst'
            : 'CPU',
      });
    }

    const preview: ParsedSchedulePreview = {
      department: plan.department,
      departmentLabel: plan.departmentLabel,
      year: plan.year,
      month: plan.month,
      monthLabel: plan.monthLabel,
      fileName: `${plan.fileName.replace(/\.pdf$/i, '')}_Update_v${
        plan.version + 1
      }.pdf`,
      sourceFormat: plan.sourceFormat,
      doctors: Array.from(
        new Set(clonedEntries.map((e) => e.doctorNormalized))
      ).sort((a, b) => a.localeCompare(b, 'de')),
      entries: clonedEntries,
    };

    try {
      await handleCommitPreview(preview);
      setActiveTab('changes');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Simulation fehlgeschlagen.'
      );
    }
  };

  const triggerIcsDownload = (
    mode: 'full' | 'delta',
    dept: DepartmentType | 'all' = 'all'
  ) => {
    let list = resolveCalendarEventsForDoctor(store, store.selectedDoctor, {
      departmentFilter: dept,
    });
    if (mode === 'delta') {
      list = list.filter(
        (ev) =>
          ev.status === 'CANCELLED' ||
          ev.recentChange !== undefined ||
          ev.sequence > 0
      );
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

    showToast(
      `${link.download} (${list.length} Termine) wurde heruntergeladen.`
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        changesCount={changesForDoctorCount}
        plansCount={store.plans.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb Left — Colleague Identity & Primary CTA Right */}
        <header className="h-16 bg-white border-b border-slate-200 px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menü öffnen"
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-md shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                KlinikPlan
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 whitespace-nowrap truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Identity selector so any colleague can use the tool */}
            <div className="flex items-center gap-2">
              <UserCheck
                className="w-4 h-4 text-teal-700 hidden sm:block shrink-0"
                aria-hidden="true"
              />
              <label htmlFor="doctor-identity-select" className="sr-only">
                Aktive Person auswählen
              </label>
              <select
                id="doctor-identity-select"
                value={store.selectedDoctor}
                onChange={(e) => handleSelectDoctor(e.target.value)}
                className="px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 hover:border-slate-300 max-w-[115px] sm:max-w-[170px] truncate"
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

            <button
              type="button"
              onClick={() => triggerIcsDownload('full', 'all')}
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ICS herunterladen</span>
              <span className="sm:hidden">.ics</span>
            </button>
          </div>
        </header>

        {/* Inline Notification Banner */}
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="bg-teal-800 text-white text-xs font-medium px-4 sm:px-8 py-2.5 flex items-center justify-between"
          >
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-teal-200 hover:text-white ml-4 text-xs underline"
            >
              Schließen
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {isLoading ? (
            <div className="space-y-4" aria-busy="true">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
              <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'calendar' && (
                <CalendarDashboard
                  selectedDoctor={store.selectedDoctor}
                  events={resolvedEvents}
                  plans={store.plans}
                  changesForDoctorCount={changesForDoctorCount}
                  activeYear={activeYear}
                  activeMonth={activeMonth}
                  onChangeMonth={(y, m) => {
                    setActiveYear(y);
                    setActiveMonth(m);
                  }}
                  departmentFilter={departmentFilter}
                  onChangeDepartmentFilter={setDepartmentFilter}
                  onDownloadIcs={(mode) =>
                    triggerIcsDownload(mode, departmentFilter)
                  }
                  onNavigateImport={() => setActiveTab('import')}
                />
              )}

              {activeTab === 'import' && (
                <PlanImportView
                  selectedDoctor={store.selectedDoctor}
                  plans={store.plans}
                  attachedSamples={attachedSamples}
                  hasBackend={hasBackend}
                  uidSequences={store.uidSequences}
                  cancelledEvents={store.cancelledEvents}
                  shiftRules={store.settings.shiftRules}
                  onCommitPreview={handleCommitPreview}
                  onDeletePlan={handleDeletePlan}
                  onClearDemoPlans={handleClearDemoPlans}
                  onSimulateUpdate={handleSimulateUpdate}
                />
              )}

              {activeTab === 'changes' && (
                <ChangeLogView
                  selectedDoctor={store.selectedDoctor}
                  changes={store.changes}
                  onDownloadDeltaIcs={() => triggerIcsDownload('delta', 'all')}
                  onNavigateImport={() => setActiveTab('import')}
                />
              )}

              {activeTab === 'export' && (
                <IcsExportView
                  selectedDoctor={store.selectedDoctor}
                  events={allDoctorEvents}
                  settings={store.settings}
                  hasBackend={hasBackend}
                  onTriggerDownload={triggerIcsDownload}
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
    </div>
  );
}
