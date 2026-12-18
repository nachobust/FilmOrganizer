import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from 'react';
import { loadAISettings, PROVIDERS, providerSettings, saveAISettings, type AISettings } from './ai';
import { AIRunModal, AISettingsModal, BriefModal } from './components/AIDialogs';
import BreakdownTable, { EXTRA_COLS, SCENE_COLS } from './components/BreakdownTable';
import CallSheetView from './components/CallSheetView';
import PdrView, { type PdrDay } from './components/PdrView';
import ScheduleView, { type ScheduleNav } from './components/ScheduleView';
import SidePanel from './components/SidePanel';
import { UpdateBanner, UpdateSettingsModal } from './components/Updates';
import WhatsNewModal, { markWhatsNewSeen, shouldShowWhatsNew } from './components/WhatsNew';
import LanguageModal from './components/LanguageModal';
import { exportJSON, exportPDF, exportXLSX } from './export';
import { importLegacyBoard, importScript, importScriptFile, NoScenesError, projectFromBrief } from './importers';
import {
  formatEighths,
  newProject,
  shootDayNumbers,
  toISO,
  type CategoryGroup,
  type Project,
} from './model';
import { askConfirm, isDesktop } from './platform';
import { LANGUAGES, language, loadLanguageChoice, saveLanguageChoice, setLanguage, t, tn } from './i18n';
import { checkForUpdate, loadUpdateSettings, saveUpdateSettings } from './updates';
import { runRules } from './rules';
import { attachShotList, projectFromShotList, readShotListFile, SHOT_LIST_ACCEPT } from './shots';
import { historyReducer, initHistory, loadSaved, savedAt, saveProject, validateProject, type Action, type History, type HistoryAction } from './store';

type ColumnGroup = CategoryGroup | 'extra';
type Tab = 'breakdown' | 'schedule' | 'pdr' | 'callsheet';
type AIDialog =
  | null
  /** `back` reopens the dialog the settings were opened from. */
  | { kind: 'settings'; back?: AIDialog }
  | { kind: 'run'; sheetIds: string[] }
  | { kind: 'brief'; title: string; text: string };
const TOGGLES: ColumnGroup[] = ['cast', 'people', 'art', 'camera', 'other', 'extra'];
const SAMPLE = 'samples/The Lighthouse Keeper.fdx';

/** Opens the schedule on the first shooting day, or today when nothing is scheduled. */
const initialNav = (p: Project): ScheduleNav => ({
  mode: 'month',
  date: [...shootDayNumbers(p.schedule).keys()][0] ?? toISO(new Date()),
});

export default function App() {
  const [history, dispatchHistory] = useReducer(
    (h: History, a: HistoryAction) => historyReducer(h, a),
    undefined,
    () => initHistory(loadSaved() ?? newProject('Untitled')),
  );
  const project = history.present;
  const dispatch: Dispatch<Action> = dispatchHistory;
  const undo = () => dispatchHistory({ type: 'undo' });
  const redo = () => dispatchHistory({ type: 'redo' });
  useEffect(() => {
    // Ctrl/Cmd+Z undoes a change to the project, Ctrl+Y or Ctrl/Cmd+Shift+Z redoes it. Inside a text
    // box the box's own undo runs instead, so typing can be corrected letter by letter there.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes((t as HTMLInputElement).type)) || t.isContentEditable))
        return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatchHistory({ type: 'undo' });
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        dispatchHistory({ type: 'redo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [tab, setTab] = useState<Tab>('breakdown');
  const [nav, setNav] = useState<ScheduleNav>(() => initialNav(project));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [visible, setVisible] = useState<Set<ColumnGroup>>(new Set(['cast', 'people', 'art', 'camera', 'other']));
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [aiSettings, setAISettings] = useState<AISettings>(loadAISettings);
  const [aiDialog, setAIDialog] = useState<AIDialog>(null);
  const [pdrDay, setPdrDay] = useState<PdrDay | null>(null);
  const [callDate, setCallDate] = useState<string | null>(null);
  const [whatsNew, setWhatsNew] = useState(() => shouldShowWhatsNew(loadSaved() !== null));
  // Interface language: "auto" follows the computer. Changing it redraws every screen (see the key below).
  const [langChoice, setLangChoice] = useState(loadLanguageChoice);
  const [lang, setLang] = useState(language);
  const [languageOpen, setLanguageOpen] = useState(false);
  const chooseLanguage = (choice: string) => {
    saveLanguageChoice(choice);
    setLangChoice(choice);
    setLang(setLanguage(choice));
  };
  // On opening, a project from last time is offered rather than silently reopened.
  const [welcome, setWelcome] = useState(() => {
    const p = loadSaved();
    return !!p && (p.sheets.length > 0 || p.title !== 'Untitled');
  });
  const closeWhatsNew = () => {
    markWhatsNewSeen();
    setWhatsNew(false);
  };
  // Update check: desktop app only (the browser version is always current), and only if turned on.
  const [updateCheck, setUpdateCheck] = useState(() => loadUpdateSettings().enabled);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [newVersion, setNewVersion] = useState<string | null>(null);
  const toggleUpdateCheck = (on: boolean) => {
    saveUpdateSettings({ enabled: on });
    setUpdateCheck(on);
    if (on) void checkForUpdate().then(setNewVersion);
  };
  useEffect(() => {
    if (isDesktop) void checkForUpdate().then(setNewVersion);
  }, []);
  const scriptInput = useRef<HTMLInputElement>(null);
  const shotListInput = useRef<HTMLInputElement>(null);
  /** The shooting date the shot list file picker is open for; null = a new project. */
  const shotListDate = useRef<string | null>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const exportMenu = useRef<HTMLDetailsElement>(null);
  const suggestMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setSaveFailed(!saveProject(project)), 300);
    return () => clearTimeout(t);
  }, [project]);

  const elMap = useMemo(() => new Map(project.elements.map((e) => [e.id, e])), [project.elements]);
  const fieldCols = visible.has('extra') ? [...SCENE_COLS, ...EXTRA_COLS] : SCENE_COLS;
  const categories = project.categories.filter((c) => visible.has(c.group));

  const sheets = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return project.sheets;
    return project.sheets.filter(
      (s) =>
        [s.scenes, s.set, s.synopsis, s.location, s.intExt, s.dayNight].some((v) => v.toLowerCase().includes(q)) ||
        s.tags.some((t) => elMap.get(t.elementId)?.name.toLowerCase().includes(q)),
    );
  }, [project.sheets, filter, elMap]);

  const stats = useMemo(() => {
    let eighths = 0;
    let pending = 0;
    let reviewed = 0;
    for (const s of project.sheets) {
      eighths += s.pages;
      pending += s.tags.filter((t) => t.state === 'suggested').length;
      if (s.reviewed) reviewed++;
    }
    const scheduled = new Set(Object.values(project.schedule.byDate).flat()).size;
    return { eighths, pending, reviewed, scheduled, days: shootDayNumbers(project.schedule).size };
  }, [project.sheets, project.schedule]);

  const replaceProject = useCallback(
    async (next: Project, confirmText = t('app.confirmReplace')) => {
      if (project.sheets.length && !(await askConfirm(confirmText))) return false;
      dispatch({ type: 'load', project: next });
      setSelectedId(next.sheets[0]?.id ?? null);
      setNav(initialNav(next));
      setError('');
      return true;
    },
    [project.sheets.length],
  );

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const openScript = async (file: File) => {
    try {
      if (await replaceProject(await importScriptFile(file))) setTab('breakdown');
    } catch (e) {
      // No scene headings: offer to read the file as a creative brief instead.
      if (e instanceof NoScenesError) setAIDialog({ kind: 'brief', title: e.title, text: e.text });
      else fail(e);
    }
  };

  const pickShotList = (date: string | null) => {
    shotListDate.current = date;
    shotListInput.current?.click();
  };

  /** A shot list starts a new project, or (with a date) fills in that shooting day and opens its shooting plan. */
  const openShotList = async (file: File, date: string | null) => {
    try {
      const shots = await readShotListFile(file);
      if (date === null) {
        // A shot list is a shoot: it opens as that day's shooting plan, dated today until the user sets the date.
        const next = projectFromShotList(file.name.replace(/\.[^.]+$/, ''), shots, toISO(new Date()));
        if (!(await replaceProject(next))) return;
        const days = [...shootDayNumbers(next.schedule).keys()];
        setPdrDay(days[0] ?? null);
        setTab('pdr');
        setNotice(
          days.length > 1
            ? t('app.shotListImportedDays', { shots: tn('count.shots', shots.length), days: days.length })
            : t('app.shotListImportedDay', { shots: tn('count.shots', shots.length) }),
        );
        return;
      }
      const { project: next, matched, created } = attachShotList(project, shots, date);
      dispatch({ type: 'load', project: next });
      setPdrDay(date);
      setTab('pdr');
      setError('');
      setNotice(
        t('app.shotListAdded', {
          shots: tn('count.shots', shots.length),
          details: [matched && tn('app.shotListMatched', matched), created && tn('app.shotListCreated', created)]
            .filter(Boolean)
            .join(t('app.listSeparator')),
        }),
      );
    } catch (e) {
      fail(e);
    }
  };

  /** Opens a FilmOrganizer project, or merges an export from the standalone strip board. */
  const openProject = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      const p = validateProject(data);
      if (p) return void (await replaceProject(p));
      const imported = importLegacyBoard(project, data);
      if (!imported) throw new Error(t('app.notAProject'));
      const merged =
        project.sheets.length === 0 && project.title === 'Untitled'
          ? { ...imported, title: file.name.replace(/\.json$/i, '').replace(/[-_]+/g, ' ') }
          : imported;
      if (
        stats.scheduled &&
        !(await askConfirm(t('app.confirmStripBoard')))
      )
        return;
      dispatch({ type: 'load', project: merged });
      setNav({ ...initialNav(merged), mode: 'week' });
      setTab('schedule');
      setError('');
    } catch (e) {
      fail(e);
    }
  };

  /** A file dropped anywhere on the window: a project opens, a shot list or script is imported. */
  const openDropped = (file: File) => {
    if (/\.json$/i.test(file.name)) return void openProject(file);
    if (/\.(xlsx|xlsm|tsv)$/i.test(file.name)) return void openShotList(file, null);
    if (/\.(pdf|docx|fdx|fountain|txt|md)$/i.test(file.name)) return void openScript(file);
    setError(t('app.cantOpenDropped', { name: file.name }));
  };
  const dropRef = useRef(openDropped);
  dropRef.current = openDropped;
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    // Only files from outside count; dragging rows and strips inside the app carries no files.
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDropping(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      const file = e.dataTransfer!.files[0];
      if (file) dropRef.current(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const loadSample = async () => {
    try {
      const res = await fetch(encodeURI(SAMPLE));
      await replaceProject(importScript(SAMPLE.split('/').pop()!, await res.text()));
    } catch (e) {
      fail(e);
    }
  };

  const runExport = async (label: string, fn: (p: Project) => void | Promise<void>) => {
    exportMenu.current?.removeAttribute('open');
    setBusy(t('app.exporting', { what: label }));
    try {
      await fn(project);
    } catch (e) {
      fail(e);
    } finally {
      setBusy('');
    }
  };

  /** Offline rule-based breakdown; only adds suggestions, never changes what the user tagged. */
  const runRuleBreakdown = (sheetIds?: string[]) => {
    suggestMenu.current?.removeAttribute('open');
    const { project: next, added, scenes } = runRules(project, sheetIds);
    dispatch({ type: 'load', project: next });
    setNotice(
      added
        ? t('app.rulesAdded', { suggestions: tn('count.suggestions', added), scenes: tn('count.scenes', scenes) })
        : t('app.rulesNothing'),
    );
  };

  const openAI = (sheetIds: string[]) => {
    suggestMenu.current?.removeAttribute('open');
    setAIDialog({ kind: 'run', sheetIds });
  };

  const aiLabel = aiSettings.provider
    ? `${PROVIDERS[aiSettings.provider].label.replace(/ \(.*\)$/, '')} · ${providerSettings(aiSettings, aiSettings.provider).model || t('app.noModel')}`
    : t('app.off');

  const toggle = (g: ColumnGroup) =>
    setVisible((v) => {
      const next = new Set(v);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });

  const selected = project.sheets.find((s) => s.id === selectedId) ?? null;

  return (
    // key: a new language redraws every screen, including rows that only redraw when their data changes.
    <div className="app" key={lang}>
      {dropping && (
        <div className="drop-overlay" aria-hidden>
          <div>
            <b>{t('app.dropTitle')}</b>
            <span>{t('app.dropText')}</span>
          </div>
        </div>
      )}
      <header className="topbar">
        <div className="brand">FilmOrganizer</div>
        <input
          className="title-input"
          value={project.title}
          onChange={(e) => dispatch({ type: 'setTitle', title: e.target.value })}
          aria-label={t('app.projectTitle')}
        />
        <span className="undo-redo">
          <button className="ghost" onClick={undo} disabled={!history.past.length} title={t('app.undoTip')} aria-label={t('app.undo')}>
            ↶
          </button>
          <button className="ghost" onClick={redo} disabled={!history.future.length} title={t('app.redoTip')} aria-label={t('app.redo')}>
            ↷
          </button>
        </span>
        <nav className="view-tabs">
          <button className={tab === 'breakdown' ? 'active' : ''} onClick={() => setTab('breakdown')}>
            {t('tab.breakdown')}
          </button>
          <button className={tab === 'schedule' ? 'active' : ''} onClick={() => setTab('schedule')}>
            {t('tab.schedule')}
          </button>
          <button className={tab === 'pdr' ? 'active' : ''} onClick={() => setTab('pdr')} title={t('tab.pdrTip')}>
            {t('tab.pdr')}
          </button>
          <button className={tab === 'callsheet' ? 'active' : ''} onClick={() => setTab('callsheet')} title={t('tab.callsheetTip')}>
            {t('tab.callsheet')}
          </button>
        </nav>
        <span className="spacer" />
        {busy && <span className="muted">{busy}</span>}
        <button className="primary" onClick={() => scriptInput.current?.click()}>
          {t('app.importScript')}
        </button>
        <button onClick={() => pickShotList(null)} title={t('app.importShotListTip')}>
          {t('app.importShotList')}
        </button>
        <button onClick={() => projectInput.current?.click()} title={t('app.openTip')}>
          {t('app.open')}
        </button>
        <details className="menu" ref={exportMenu}>
          <summary>{t('app.export')}</summary>
          <div className="menu-items">
            <button onClick={() => runExport(t('app.exportWhatExcel'), exportXLSX)} disabled={!project.sheets.length}>
              {t('app.exportExcel')} <span className="muted">.xlsx</span>
            </button>
            <button onClick={() => runExport(t('app.exportWhatPdf'), exportPDF)} disabled={!project.sheets.length}>
              {t('app.exportPdf')} <span className="muted">.pdf</span>
            </button>
            <button onClick={() => runExport(t('app.exportWhatProject'), exportJSON)}>
              {t('app.exportProject')} <span className="muted">.json</span>
            </button>
          </div>
        </details>
        <button onClick={() => replaceProject(newProject('Untitled'))}>{t('app.new')}</button>
        <input
          ref={scriptInput}
          type="file"
          accept=".pdf,.docx,.fdx,.fountain,.txt,.md"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void openScript(f);
          }}
        />
        <input
          ref={shotListInput}
          type="file"
          accept={SHOT_LIST_ACCEPT}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void openShotList(f, shotListDate.current);
          }}
        />
        <input
          ref={projectInput}
          type="file"
          accept=".json,.pdf,.docx,.fdx,.fountain,.txt,.md"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            // Projects open as they are; scripts and briefs go through the same import as Import script.
            if (f) void (/\.json$/i.test(f.name) ? openProject(f) : openScript(f));
          }}
        />
      </header>

      {tab === 'breakdown' && (
        <div className="toolbar">
          <input className="search" placeholder={t('app.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="toggles">
            {TOGGLES.map((g) => (
              <button key={g} className={`pill ${visible.has(g) ? 'on' : ''}`} onClick={() => toggle(g)}>
                {t(`group.${g}`)}
              </button>
            ))}
          </div>
          <span className="spacer" />
          <details className="menu" ref={suggestMenu}>
            <summary>{t('app.suggest')}</summary>
            <div className="menu-items">
              <div className="menu-label">{t('app.suggestRules')}</div>
              <button onClick={() => runRuleBreakdown()} disabled={!project.sheets.length}>
                {t('app.allScenes')}
              </button>
              <button onClick={() => runRuleBreakdown([selectedId!])} disabled={!selectedId}>
                {t('app.selectedScene')}
              </button>
              <div className="menu-label">{t('app.suggestAI', { ai: aiLabel })}</div>
              <button onClick={() => openAI(project.sheets.map((s) => s.id))} disabled={!project.sheets.length}>
                {t('app.allScenesAI')}
              </button>
              <button onClick={() => openAI([selectedId!])} disabled={!selectedId}>
                {t('app.selectedSceneAI')}
              </button>
              <button
                onClick={() => {
                  suggestMenu.current?.removeAttribute('open');
                  setAIDialog({ kind: 'settings' });
                }}
              >
                {t('app.aiSettingsMenu')}
              </button>
            </div>
          </details>
          <button onClick={() => dispatch({ type: 'addSheet', afterId: selectedId ?? undefined })}>{t('app.addScene')}</button>
          {stats.pending > 0 && (
            <button
              onClick={async () =>
                (await askConfirm(tn('app.confirmAcceptAll', stats.pending))) && dispatch({ type: 'acceptAll' })
              }
            >
              {t('app.acceptAll')}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="error" role="alert">
          {error}{' '}
          <button className="ghost" onClick={() => setError('')}>
            ✕
          </button>
        </div>
      )}

      {saveFailed && (
        <div className="error" role="alert">
          {t('app.saveFailed')}{' '}
          <button className="primary" onClick={() => runExport(t('app.exportWhatProject'), exportJSON)}>
            {t('app.exportProjectFile')}
          </button>
        </div>
      )}

      {newVersion && <UpdateBanner version={newVersion} onClose={() => setNewVersion(null)} />}

      {notice && (
        <div className="notice" role="status">
          {notice}{' '}
          <button className="ghost" onClick={() => setNotice('')}>
            ✕
          </button>
        </div>
      )}

      <main className="main">
        {tab === 'callsheet' ? (
          <CallSheetView
            project={project}
            date={callDate}
            setDate={setCallDate}
            dispatch={dispatch}
            onError={fail}
            onGoToSchedule={() => setTab('schedule')}
          />
        ) : tab === 'pdr' ? (
          <PdrView
            project={project}
            day={pdrDay}
            setDay={setPdrDay}
            dispatch={dispatch}
            onUploadForDay={pickShotList}
            onError={fail}
            onGoToSchedule={() => setTab('schedule')}
            onImportShotList={() => pickShotList(null)}
          />
        ) : tab === 'schedule' ? (
          <ScheduleView
            project={project}
            nav={nav}
            setNav={setNav}
            dispatch={dispatch}
            elMap={elMap}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onOpenInBreakdown={(id) => {
              setSelectedId(id);
              setTab('breakdown');
            }}
            onOpenPdr={(date) => {
              // A day without any shots asks for its shot list first; otherwise straight to its shooting plan.
              const ids = new Set(project.schedule.byDate[date] ?? []);
              if (!project.shots.some((s) => ids.has(s.sheetId))) return pickShotList(date);
              setPdrDay(date);
              setTab('pdr');
            }}
          />
        ) : (
          <>
            {project.sheets.length === 0 ? (
              <div className="empty">
                <h2>{t('empty.title')}</h2>
                <p>{t('empty.script')}</p>
                <p>{t('empty.shotList')}</p>
                <div className="empty-actions">
                  <button className="primary" onClick={() => scriptInput.current?.click()}>
                    {t('app.importScript')}
                  </button>
                  <button className="primary" onClick={() => pickShotList(null)}>
                    {t('app.importShotList')}
                  </button>
                  <button onClick={loadSample}>{t('empty.sample')}</button>
                  <button onClick={() => dispatch({ type: 'addSheet' })}>{t('empty.blank')}</button>
                </div>
              </div>
            ) : (
              <BreakdownTable
                sheets={sheets}
                fieldCols={fieldCols}
                categories={categories}
                elMap={elMap}
                selectedId={selectedId}
                dispatch={dispatch}
                onSelect={setSelectedId}
              />
            )}
            <SidePanel project={project} sheet={selected} elMap={elMap} dispatch={dispatch} onSelect={setSelectedId} />
          </>
        )}
      </main>

      <footer className="statusbar">
        <span>{tn('status.scenes', project.sheets.length)}</span>
        <span>{t('status.pages', { pages: formatEighths(stats.eighths) || '0' })}</span>
        <span>{t('status.reviewed', { done: stats.reviewed, total: project.sheets.length })}</span>
        <span className={stats.pending ? 'warn' : ''}>{tn('status.pending', stats.pending)}</span>
        <span>
          {t('status.scheduled', { done: stats.scheduled, total: project.sheets.length, days: tn('count.shootingDays', stats.days) })}
        </span>
        <span className="spacer" />
        <button className="link" onClick={() => setWhatsNew(true)}>
          {t('status.whatsNew')}
        </button>
        {isDesktop && (
          <button className="link" onClick={() => setUpdatesOpen(true)} title={t('status.updatesTip')}>
            {t('status.updates', { state: updateCheck ? t('app.on') : t('app.off') })}
          </button>
        )}
        <button className="link" onClick={() => setAIDialog({ kind: 'settings' })} title={t('status.aiTip')}>
          {t('status.ai', { ai: aiLabel })}
        </button>
        <button className="link" onClick={() => setLanguageOpen(true)} title={t('status.languageTip')}>
          {t('status.language', { language: LANGUAGES.find((l) => l.code === lang)?.name ?? lang })}
        </button>
        {saveFailed ? (
          <span className="warn">{t('status.notSaved')}</span>
        ) : (
          <span className="muted">{t('status.saved')}</span>
        )}
      </footer>

      {languageOpen && <LanguageModal choice={langChoice} onChoose={chooseLanguage} onClose={() => setLanguageOpen(false)} />}
      {updatesOpen && (
        <UpdateSettingsModal
          enabled={updateCheck}
          onChange={toggleUpdateCheck}
          onFound={setNewVersion}
          onClose={() => setUpdatesOpen(false)}
        />
      )}
      {welcome && !whatsNew && (
        <div className="modal-overlay">
          <div className="modal" role="dialog" aria-labelledby="welcome-title">
            <h3 id="welcome-title">{t('welcome.title')}</h3>
            <p className="modal-text">
              {savedAt()
                ? t('welcome.savedAt', {
                    when: new Date(savedAt()!).toLocaleString(lang === 'en' ? 'en-GB' : lang, { dateStyle: 'medium', timeStyle: 'short' }),
                  })
                : t('welcome.saved')}{' '}
              {t('welcome.autosave')}
            </p>
            <div className="welcome-actions">
              <button className="primary" autoFocus onClick={() => setWelcome(false)}>
                {t('welcome.continue', { title: project.title || 'Untitled' })}
              </button>
              <button
                onClick={() => {
                  setWelcome(false);
                  projectInput.current?.click();
                }}
              >
                {t('welcome.open')}
              </button>
              <button
                onClick={async () => {
                  setWelcome(false);
                  await replaceProject(newProject('Untitled'), t('welcome.confirmNew'));
                }}
              >
                {t('welcome.new')}
              </button>
            </div>
          </div>
        </div>
      )}
      {whatsNew && (
        <WhatsNewModal
          updateCheck={isDesktop ? { on: updateCheck, set: toggleUpdateCheck } : undefined}
          onClose={closeWhatsNew}
          onTry={() => {
            closeWhatsNew();
            setTab('pdr');
          }}
        />
      )}
      {aiDialog?.kind === 'settings' && (
        <AISettingsModal
          settings={aiSettings}
          onSave={(s) => {
            setAISettings(s);
            saveAISettings(s);
          }}
          onClose={() => setAIDialog(aiDialog.back ?? null)}
        />
      )}
      {aiDialog?.kind === 'brief' && (
        <BriefModal
          title={aiDialog.title}
          text={aiDialog.text}
          settings={aiSettings}
          onDone={async (scenes, by) => {
            if (!(await replaceProject(projectFromBrief(aiDialog.title, scenes, by)))) return;
            setAIDialog(null);
            setTab('breakdown');
            setNotice(
              t('app.briefDone', { scenes: tn('count.scenes', scenes.length), title: aiDialog.title }),
            );
          }}
          onOpenSettings={() => setAIDialog({ kind: 'settings', back: aiDialog })}
          onClose={() => setAIDialog(null)}
        />
      )}
      {aiDialog?.kind === 'run' && (
        <AIRunModal
          project={project}
          sheetIds={aiDialog.sheetIds}
          settings={aiSettings}
          onSuggestions={(items) => dispatch({ type: 'addSuggestions', source: 'ai', items })}
          onOpenSettings={() => setAIDialog({ kind: 'settings', back: aiDialog })}
          onClose={() => setAIDialog(null)}
        />
      )}

      <datalist id="dl-intext">
        {['INT', 'EXT', 'INT/EXT'].map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="dl-daynight">
        {['DAY', 'AFTERNOON', 'NIGHT', 'DAWN', 'DUSK', 'MORNING', 'EVENING', 'CONTINUOUS', 'LATER'].map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      {project.categories.map((c) => (
        <datalist key={c.id} id={`dl-${c.id}`}>
          {project.elements
            .filter((e) => e.categoryId === c.id)
            .map((e) => (
              <option key={e.id} value={e.name} />
            ))}
        </datalist>
      ))}
    </div>
  );
}
