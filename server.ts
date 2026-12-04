import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  AppSettings,
  AppStoreState,
  DepartmentType,
  ParsedSchedulePreview,
  SchedulePlan,
} from './src/types/schedule';
import {
  ATTACHED_SAMPLE_FILES,
  createInitialStoreState,
} from './src/data/seedPlans';
import {
  diffSchedulePlans,
  generateIcsContent,
  getAllKnownDoctors,
  normalizeDoctorName,
  resolveCalendarEventsForDoctor,
  slugifyForUid,
} from './src/utils/shiftEngine';
import { parseUploadedSchedule } from './server/scheduleParser';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'klinikplan-store.json');

function loadStore(): AppStoreState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as AppStoreState;
      if (
        parsed &&
        Array.isArray(parsed.plans) &&
        parsed.settings?.shiftRules &&
        !parsed.plans.some((p) => p.id.startsWith('seed-')) &&
        parsed.settings.shiftRules.some(
          (r) => r.id === 'kard-hausdienst' && Boolean(r.dayOverrides?.fri)
        )
      ) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Fehler beim Laden des lokalen Speichers, initialisiere neu:', err);
  }
  const initial = createInitialStoreState();
  saveStore(initial);
  return initial;
}

function saveStore(state: AppStoreState): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Fehler beim Speichern des lokalen Speichers:', err);
  }
}

let store: AppStoreState = loadStore();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // --- API: Full application state ---
  app.get('/api/state', (_req, res) => {
    res.json({
      state: store,
      attachedSamples: ATTACHED_SAMPLE_FILES,
    });
  });

  // --- API: Update active doctor identity ---
  app.put('/api/doctor', (req, res) => {
    const raw = String(req.body?.selectedDoctor ?? '').trim();
    if (!raw) {
      res.status(400).json({ error: 'Bitte einen gültigen Arztnamen angeben.' });
      return;
    }
    store = {
      ...store,
      selectedDoctor: normalizeDoctorName(raw),
    };
    saveStore(store);
    res.json({ state: store });
  });

  // --- API: Update persistent settings & shift time rules ---
  app.put('/api/settings', (req, res) => {
    const incoming = req.body?.settings as AppSettings | undefined;
    if (!incoming || !Array.isArray(incoming.shiftRules)) {
      res.status(400).json({ error: 'Ungültige Einstellungsdaten.' });
      return;
    }
    store = {
      ...store,
      settings: incoming,
    };
    saveStore(store);
    res.json({ state: store });
  });

  // --- API: Parse uploaded PDF, JPG/PNG, DOCX, XLSX, CSV ---
  app.post('/api/parse', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Keine Datei übermittelt.' });
        return;
      }
      const hintDept = req.body?.department as DepartmentType | undefined;
      const preview = await parseUploadedSchedule(
        file.buffer,
        file.originalname,
        file.mimetype,
        hintDept && ['intensiv', 'kardiologie_dienst', 'kardiologie_station'].includes(hintDept)
          ? hintDept
          : undefined
      );

      // Compute diff preview against existing plan for same department + year + month
      const existingPlan = store.plans.find(
        (p) =>
          p.department === preview.department &&
          p.year === preview.year &&
          p.month === preview.month
      );
      const nextVersion = existingPlan ? existingPlan.version + 1 : 1;
      const tempPlan: SchedulePlan = {
        ...preview,
        id: `preview-${Date.now()}`,
        version: nextVersion,
        importedAt: new Date().toISOString(),
      };
      const diffPreview = diffSchedulePlans(
        existingPlan,
        tempPlan,
        store.uidSequences,
        store.cancelledEvents,
        store.settings.shiftRules
      );

      res.json({
        preview,
        existingVersion: existingPlan?.version ?? 0,
        nextVersion,
        diffSummary: diffPreview.summaryCounts,
        detectedChanges: diffPreview.changes,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Fehler beim Auslesen der Datei.';
      res.status(500).json({ error: message });
    }
  });

  // --- API: Parse one of the attached sample PDFs live ---
  app.post('/api/parse-sample', async (req, res) => {
    try {
      const sampleId = String(req.body?.sampleId ?? '');
      const sample = ATTACHED_SAMPLE_FILES.find((s) => s.id === sampleId);
      if (!sample) {
        res.status(404).json({ error: 'Beispielplan nicht gefunden.' });
        return;
      }
      const absPath = path.resolve(
        process.cwd(),
        'public',
        sample.publicPath.replace(/^\.?\//, '')
      );
      if (!fs.existsSync(absPath)) {
        res.status(404).json({ error: 'PDF-Datei auf dem Server nicht gefunden.' });
        return;
      }
      const buffer = fs.readFileSync(absPath);
      const preview = await parseUploadedSchedule(
        buffer,
        sample.fileName,
        'application/pdf',
        sample.department
      );

      const existingPlan = store.plans.find(
        (p) =>
          p.department === preview.department &&
          p.year === preview.year &&
          p.month === preview.month
      );
      const nextVersion = existingPlan ? existingPlan.version + 1 : 1;
      const tempPlan: SchedulePlan = {
        ...preview,
        id: `preview-${Date.now()}`,
        version: nextVersion,
        importedAt: new Date().toISOString(),
      };
      const diffPreview = diffSchedulePlans(
        existingPlan,
        tempPlan,
        store.uidSequences,
        store.cancelledEvents,
        store.settings.shiftRules
      );

      res.json({
        preview,
        existingVersion: existingPlan?.version ?? 0,
        nextVersion,
        diffSummary: diffPreview.summaryCounts,
        detectedChanges: diffPreview.changes,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Fehler beim Auslesen des Beispielplans.';
      res.status(500).json({ error: message });
    }
  });

  // --- API: Commit a parsed (or edited) schedule into local store with automatic diffing ---
  app.post('/api/plans/commit', (req, res) => {
    const preview = req.body?.preview as ParsedSchedulePreview | undefined;
    if (!preview || !Array.isArray(preview.entries)) {
      res.status(400).json({ error: 'Ungültige Plandaten zum Speichern.' });
      return;
    }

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
        : `plan-${preview.department}-${preview.year}-${String(preview.month).padStart(2, '0')}`,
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

    store = {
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

    saveStore(store);
    res.json({
      state: store,
      committedPlan,
      diffSummary: diff.summaryCounts,
      newChangesCount: diff.changes.length,
    });
  });

  // --- API: Delete a stored schedule plan ---
  app.delete('/api/plans/:id', (req, res) => {
    const id = req.params.id;
    const nextPlans = store.plans.filter((p) => p.id !== id);
    if (nextPlans.length === store.plans.length) {
      res.status(404).json({ error: 'Dienstplan nicht gefunden.' });
      return;
    }
    store = {
      ...store,
      plans: nextPlans,
    };
    saveStore(store);
    res.json({ state: store });
  });

  // --- API: Reset store to initial seeded schedules ---
  app.post('/api/reset', (_req, res) => {
    store = createInitialStoreState();
    saveStore(store);
    res.json({ state: store });
  });

  // --- API: Live RFC 5545 ICS/iCal Feed & Download per doctor ---
  app.get('/api/feed/:doctorSlug.ics', (req, res) => {
    const requestedSlug = slugifyForUid(req.params.doctorSlug || '');
    const knownDoctors = getAllKnownDoctors(store.plans);
    const matchedDoctor =
      knownDoctors.find((d) => slugifyForUid(d) === requestedSlug) ??
      req.params.doctorSlug;

    const deptQuery = String(req.query.department ?? 'all') as
      | DepartmentType
      | 'all';
    const mode = String(req.query.mode ?? 'full');
    const isDownload = req.query.download === '1';

    let events = resolveCalendarEventsForDoctor(store, matchedDoctor, {
      departmentFilter:
        deptQuery === 'intensiv' ||
        deptQuery === 'kardiologie_dienst' ||
        deptQuery === 'kardiologie_station'
          ? deptQuery
          : 'all',
    });

    if (mode === 'delta') {
      events = events.filter(
        (ev) => ev.status === 'CANCELLED' || ev.recentChange !== undefined || ev.sequence > 0
      );
    }

    const icsText = generateIcsContent(events, store.settings, matchedDoctor);
    const safeFileName = `KlinikPlan_${slugifyForUid(matchedDoctor)}${
      mode === 'delta' ? '_Aenderungen' : ''
    }.ics`;

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    if (isDownload) {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFileName}"`
      );
    } else {
      res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    }
    res.send(icsText);
  });

  const httpServer = http.createServer(app);

  // --- Frontend serving (Vite dev middleware in dev, dist/ in prod) ---
  if (process.env.NODE_ENV !== 'production') {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });

    // When HMR is disabled, serve a WebSocket-free @vite/client shim so CSS injection works
    // cleanly without triggering unhandled WebSocket connection errors in the browser.
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KlinikPlan läuft lokal auf http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Serverstart fehlgeschlagen:', err);
  process.exit(1);
});
