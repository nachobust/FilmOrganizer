import { useMemo, useRef, useState, type Dispatch } from 'react';
import { buildCallSheet, conflictText, scheduleConflicts } from '../callsheet';
import { exportCallSheetPDF, exportCallSheetXLSX } from '../callsheet-export';
import { fromISO, shootDayNumbers, uid, type CrewMember, type Project } from '../model';
import type { Action } from '../store';
import { dateLocale, t, type MessageKey } from '../i18n';

const fmtDay = (iso: string) =>
  fromISO(iso).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** The crew most shoots start from; added in one click (in the interface language) and edited from there. */
const STANDARD_CREW: [MessageKey, MessageKey][] = [
  ['crew.direction', 'crew.director'],
  ['crew.direction', 'crew.firstAD'],
  ['crew.direction', 'crew.secondAD'],
  ['crew.production', 'crew.producer'],
  ['crew.production', 'crew.productionManager'],
  ['crew.production', 'crew.productionAssistant'],
  ['crew.camera', 'crew.dop'],
  ['crew.camera', 'crew.firstAC'],
  ['crew.electric', 'crew.gaffer'],
  ['crew.grip', 'crew.keyGrip'],
  ['crew.sound', 'crew.soundMixer'],
  ['crew.art', 'crew.productionDesigner'],
  ['crew.wardrobe', 'crew.costumeDesigner'],
  ['crew.makeup', 'crew.makeupHair'],
  ['crew.script', 'crew.scriptSupervisor'],
];

/** The call sheet's key contacts, named in the interface language on screen. */
const CONTACT_ROLES: Record<string, MessageKey> = {
  Director: 'cs.director',
  Producer: 'cs.producer',
  'Production manager': 'cs.productionManager',
};

type View = 'sheet' | 'setup';

export default function CallSheetView(props: {
  project: Project;
  date: string | null;
  setDate: (d: string) => void;
  dispatch: Dispatch<Action>;
  onError: (e: unknown) => void;
  onGoToSchedule: () => void;
}) {
  const { project, dispatch } = props;
  const [view, setView] = useState<View>('sheet');
  const dayNumbers = useMemo(() => shootDayNumbers(project.schedule), [project.schedule]);
  const dates = [...dayNumbers.keys()];
  const date = props.date && dayNumbers.has(props.date) ? props.date : (dates[0] ?? null);

  return (
    <div className="callsheet">
      <div className="sched-head">
        <nav className="seg">
          <button className={view === 'sheet' ? 'active' : ''} onClick={() => setView('sheet')}>
            {t('tab.callsheet')}
          </button>
          <button className={view === 'setup' ? 'active' : ''} onClick={() => setView('setup')}>
            {t('cs.setup')}
          </button>
        </nav>
        {view === 'sheet' && date && (
          <select value={date} onChange={(e) => props.setDate(e.target.value)} aria-label={t('pdr.shootingDay')}>
            {dates.map((d) => (
              <option key={d} value={d}>
                {t('sched.dayNo', { n: dayNumbers.get(d)! })} · {fmtDay(d)}
              </option>
            ))}
          </select>
        )}
        <span className="spacer" />
        {view === 'sheet' && date && <ExportMenu project={project} date={date} onError={props.onError} />}
      </div>
      {view === 'setup' ? (
        <Setup project={project} dispatch={dispatch} />
      ) : date ? (
        <Sheet project={project} date={date} dispatch={dispatch} />
      ) : (
        <div className="empty">
          <h2>{t('pdr.noDays')}</h2>
          <p>{t('cs.noDaysText')}</p>
          <div className="empty-actions">
            <button className="primary" onClick={props.onGoToSchedule}>
              {t('pdr.goToSchedule')}
            </button>
            <button onClick={() => setView('setup')}>{t('cs.setUp')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ExportMenu(props: { project: Project; date: string; onError: (e: unknown) => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    menu.current?.removeAttribute('open');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      props.onError(e);
    } finally {
      setBusy(false);
    }
  };
  const sheet = () => buildCallSheet(props.project, props.date);
  return (
    <>
      {busy && <span className="muted">{t('pdr.exporting')}</span>}
      <details className="menu" ref={menu}>
        <summary>{t('cs.export')}</summary>
        <div className="menu-items">
          <button onClick={() => run(() => exportCallSheetPDF(sheet()))}>
            PDF <span className="muted">.pdf</span>
          </button>
          <button onClick={() => run(() => exportCallSheetXLSX(sheet()))}>
            Excel <span className="muted">.xlsx</span>
          </button>
        </div>
      </details>
    </>
  );
}

/** A text box that saves as you type, used across the call sheet. */
function Field(props: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; wide?: boolean }) {
  return (
    <input
      className={`cs-field ${props.wide ? 'wide' : ''}`}
      type={props.type ?? 'text'}
      value={props.value}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

function Sheet(props: { project: Project; date: string; dispatch: Dispatch<Action> }) {
  const { project, date, dispatch } = props;
  const cs = useMemo(() => buildCallSheet(project, date), [project, date]);
  // On screen in the interface language; the exported files use the English call sheet above.
  const conflicts = useMemo(() => scheduleConflicts(project).filter((c) => c.date === date).map(conflictText), [project, date]);
  const dateText = fromISO(date).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const day = (patch: { weather?: string; sunrise?: string; sunset?: string; notes?: string }) =>
    dispatch({ type: 'setCallSheet', date, patch });
  return (
    <div className="cs-page">
      <header className="cs-title">
        <div>
          <h2>{cs.title || 'Untitled'}</h2>
          <div className="muted">{t('tab.callsheet')}</div>
        </div>
        <div className="cs-day">
          <b>{cs.dayOff ? t('sched.dayOff') : t('cs.dayOf', { n: cs.dayNo, total: cs.totalDays })}</b>
          <span>{dateText}</span>
        </div>
      </header>

      {conflicts.length > 0 && (
        <div className="cs-conflicts" role="alert">
          {conflicts.map((c) => (
            <div key={c}>⚠ {c}</div>
          ))}
        </div>
      )}

      <section className="cs-grid">
        <div className="cs-box">
          <h4>{t('cs.keyTimes')}</h4>
          <dl>
            <dt>{t('cs.crewCall')}</dt>
            <dd>{cs.times.crewCall}</dd>
            <dt>{t('cs.shooting')}</dt>
            <dd>{cs.times.shooting || '—'}</dd>
            <dt>{t('pdr.lunch')}</dt>
            <dd>{cs.times.lunch || '—'}</dd>
            <dt>{t('pdr.wrap')}</dt>
            <dd>{cs.times.wrap || '—'}</dd>
          </dl>
          {!cs.times.shooting && <p className="hint">{t('cs.timesHint')}</p>}
        </div>
        <div className="cs-box">
          <h4>{t('cs.conditions')}</h4>
          <dl>
            <dt>{t('cs.sunrise')}</dt>
            <dd>
              <Field type="time" value={cs.sunrise} onChange={(v) => day({ sunrise: v })} />
            </dd>
            <dt>{t('cs.sunset')}</dt>
            <dd>
              <Field type="time" value={cs.sunset} onChange={(v) => day({ sunset: v })} />
            </dd>
            <dt>{t('cs.weather')}</dt>
            <dd>
              <Field value={cs.weather} placeholder={t('cs.weatherPlaceholder')} onChange={(v) => day({ weather: v })} wide />
            </dd>
          </dl>
        </div>
        <div className="cs-box">
          <h4>{t('cs.keyContacts')}</h4>
          {cs.contacts.length ? (
            <dl>
              {cs.contacts.map((c) => (
                <span key={c.role} className="cs-contact">
                  <dt>{CONTACT_ROLES[c.role] ? t(CONTACT_ROLES[c.role]) : c.role}</dt>
                  <dd>
                    {c.name}
                    {c.phone && <span className="muted"> · {c.phone}</span>}
                  </dd>
                </span>
              ))}
            </dl>
          ) : (
            <p className="hint">{t('cs.contactsHint')}</p>
          )}
        </div>
      </section>

      <section>
        <h4 className="section-title">{t('cs.locations')}</h4>
        <table className="cs-table">
          <thead>
            <tr>
              <th>{t('col.set')}</th>
              <th>{t('cs.address')}</th>
              <th>{t('cs.parking')}</th>
              <th>{t('cs.hospital')}</th>
            </tr>
          </thead>
          <tbody>
            {cs.locations.map((l) => (
              <tr key={l.set}>
                <td>
                  <b>{l.set}</b>
                </td>
                {(['address', 'parking', 'hospital'] as const).map((k) => (
                  <td key={k}>
                    <Field value={l[k]} onChange={(v) => dispatch({ type: 'setLocation', set: l.set, patch: { [k]: v } })} wide />
                  </td>
                ))}
              </tr>
            ))}
            {!cs.locations.length && (
              <tr>
                <td colSpan={4} className="muted">
                  {t('cs.noScenes')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section>
        <h4 className="section-title">{t('ai.scenes')}</h4>
        <table className="cs-table">
          <thead>
            <tr>
              <th className="c-narrow">{t('pdr.time')}</th>
              <th className="c-narrow">{t('cs.sc')}</th>
              <th>{t('col.set')}</th>
              <th className="c-narrow">{t('cs.ieDn')}</th>
              <th>{t('col.synopsis')}</th>
              <th className="c-narrow">{t('col.pages')}</th>
              <th className="c-narrow">{t('group.cast')}</th>
            </tr>
          </thead>
          <tbody>
            {cs.scenes.map((s) => (
              <tr key={s.sheetId}>
                <td>{s.time || '—'}</td>
                <td>
                  <b>{s.scene || '—'}</b>
                </td>
                <td>{s.set}</td>
                <td>{s.ieDn}</td>
                <td>{s.synopsis}</td>
                <td>{s.pages}</td>
                <td>{s.cast}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h4 className="section-title">{t('cs.castCall')}</h4>
        <table className="cs-table">
          <thead>
            <tr>
              <th className="c-narrow">{t('cs.id')}</th>
              <th>{t('cs.character')}</th>
              <th>{t('cs.actor')}</th>
              <th className="c-narrow">{t('cs.pickup')}</th>
              <th className="c-narrow">{t('pdr.call')}</th>
              <th className="c-narrow">{t('cs.makeup')}</th>
              <th className="c-narrow">{t('cs.onSet')}</th>
            </tr>
          </thead>
          <tbody>
            {cs.cast.map((c) => (
              <tr key={c.elementId} className={c.warning ? 'cs-warn' : ''}>
                <td>{c.id}</td>
                <td>
                  <b>{c.character}</b>
                  {c.warning && <div className="row-warning">⚠ {t('cs.notAvailable')}</div>}
                </td>
                <td>
                  {c.actor || <span className="muted">—</span>}
                  {c.phone && <div className="muted">{c.phone}</div>}
                </td>
                {(['pickup', 'call', 'makeup', 'onSet'] as const).map((k) => (
                  <td key={k}>
                    <Field
                      type="time"
                      value={c[k]}
                      onChange={(v) => dispatch({ type: 'setCastTimes', date, elementId: c.elementId, patch: { [k]: v } })}
                    />
                  </td>
                ))}
              </tr>
            ))}
            {!cs.cast.length && (
              <tr>
                <td colSpan={7} className="muted">
                  {t('cs.noCast')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section>
        <h4 className="section-title">{t('cs.crewCallTitle')}</h4>
        {cs.crew.length ? (
          <table className="cs-table">
            <thead>
              <tr>
                <th>{t('cs.department')}</th>
                <th>{t('cs.role')}</th>
                <th>{t('cs.name')}</th>
                <th>{t('cs.phone')}</th>
                <th className="c-narrow">{t('pdr.call')}</th>
              </tr>
            </thead>
            <tbody>
              {cs.crew.map((c, i) => (
                <tr key={i}>
                  <td>{c.department}</td>
                  <td>{c.role}</td>
                  <td>{c.name}</td>
                  <td>{c.phone}</td>
                  <td>{c.call}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="hint">{t('cs.crewHint')}</p>
        )}
      </section>

      <section>
        <h4 className="section-title">{t('category.notes')}</h4>
        <textarea
          className="cs-notes"
          value={cs.notes}
          rows={3}
          placeholder={t('cs.notesPlaceholder')}
          onChange={(e) => day({ notes: e.target.value })}
        />
      </section>
    </div>
  );
}

function Setup(props: { project: Project; dispatch: Dispatch<Action> }) {
  const { project, dispatch } = props;
  const pr = project.production;
  const cast = project.elements.filter((e) => e.categoryId === 'cast').sort((a, b) => (a.castId ?? 999) - (b.castId ?? 999));
  const sets = [...new Set(project.sheets.map((s) => s.set.trim().toUpperCase()).filter(Boolean))].sort();
  const setCrew = (crew: CrewMember[]) => dispatch({ type: 'setCrew', crew });
  const editCrew = (id: string, patch: Partial<CrewMember>) => setCrew(pr.crew.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const conflicts = useMemo(() => scheduleConflicts(project), [project]);

  return (
    <div className="cs-page">
      <section>
        <h4 className="section-title">{t('crew.production')}</h4>
        <div className="cs-form">
          {(
            [
              ['company', 'cs.company'],
              ['director', 'cs.director'],
              ['producer', 'cs.producer'],
              ['productionManager', 'cs.productionManager'],
              ['contactPhone', 'cs.productionPhone'],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {t(label)}
              <Field value={pr[k]} onChange={(v) => dispatch({ type: 'setProduction', patch: { [k]: v } })} wide />
            </label>
          ))}
        </div>
      </section>

      <section>
        <h4 className="section-title">
          {t('group.cast')} <span className="count">({cast.length})</span>
        </h4>
        <table className="cs-table">
          <thead>
            <tr>
              <th className="c-narrow">{t('cs.id')}</th>
              <th>{t('cs.character')}</th>
              <th>{t('cs.actor')}</th>
              <th>{t('cs.phone')}</th>
              <th>{t('cs.notAvailableOn')}</th>
            </tr>
          </thead>
          <tbody>
            {cast.map((el) => (
              <tr key={el.id}>
                <td>{el.castId ?? ''}</td>
                <td>
                  <b>{el.name}</b>
                  {conflicts
                    .filter((c) => c.elementId === el.id)
                    .map((c) => (
                      <div key={c.date + c.sheetId} className="row-warning">
                        ⚠ {conflictText(c)}
                      </div>
                    ))}
                </td>
                <td>
                  <Field value={el.actor ?? ''} placeholder={t('cs.actorName')} onChange={(v) => dispatch({ type: 'updateElement', elementId: el.id, patch: { actor: v } })} wide />
                </td>
                <td>
                  <Field value={el.phone ?? ''} onChange={(v) => dispatch({ type: 'updateElement', elementId: el.id, patch: { phone: v } })} wide />
                </td>
                <td>
                  <Unavailable
                    dates={el.unavailable ?? []}
                    onChange={(unavailable) => dispatch({ type: 'updateElement', elementId: el.id, patch: { unavailable } })}
                  />
                </td>
              </tr>
            ))}
            {!cast.length && (
              <tr>
                <td colSpan={5} className="muted">
                  {t('cs.noCastYet')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section>
        <h4 className="section-title">
          {t('cs.crew')} <span className="count">({pr.crew.length})</span>
        </h4>
        <table className="cs-table">
          <thead>
            <tr>
              <th>{t('cs.department')}</th>
              <th>{t('cs.role')}</th>
              <th>{t('cs.name')}</th>
              <th>{t('cs.phone')}</th>
              <th className="c-narrow" title={t('cs.ownCallTip')}>
                {t('cs.ownCall')}
              </th>
              <th className="c-del" />
            </tr>
          </thead>
          <tbody>
            {pr.crew.map((c) => (
              <tr key={c.id}>
                {(['department', 'role', 'name', 'phone'] as const).map((k) => (
                  <td key={k}>
                    <Field value={c[k]} onChange={(v) => editCrew(c.id, { [k]: v })} wide />
                  </td>
                ))}
                <td>
                  <Field type="time" value={c.call} onChange={(v) => editCrew(c.id, { call: v })} />
                </td>
                <td className="c-del">
                  <button className="ghost del" onClick={() => setCrew(pr.crew.filter((x) => x.id !== c.id))} aria-label={t('tag.remove')}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="cs-actions">
          <button onClick={() => setCrew([...pr.crew, { id: uid(), department: '', role: '', name: '', phone: '', call: '' }])}>
            {t('cs.addCrew')}
          </button>
          {!pr.crew.length && (
            <button
              onClick={() =>
                setCrew(STANDARD_CREW.map(([department, role]) => ({ id: uid(), department: t(department), role: t(role), name: '', phone: '', call: '' })))
              }
            >
              {t('cs.standardCrew')}
            </button>
          )}
        </div>
      </section>

      <section>
        <h4 className="section-title">
          {t('cs.locations')} <span className="count">({sets.length})</span>
        </h4>
        <table className="cs-table">
          <thead>
            <tr>
              <th>{t('col.set')}</th>
              <th>{t('cs.address')}</th>
              <th>{t('cs.parking')}</th>
              <th>{t('cs.hospital')}</th>
              <th>{t('category.notes')}</th>
            </tr>
          </thead>
          <tbody>
            {sets.map((set) => {
              const l = pr.locations[set];
              return (
                <tr key={set}>
                  <td>
                    <b>{set}</b>
                  </td>
                  {(['address', 'parking', 'hospital', 'notes'] as const).map((k) => (
                    <td key={k}>
                      <Field value={l?.[k] ?? ''} onChange={(v) => dispatch({ type: 'setLocation', set, patch: { [k]: v } })} wide />
                    </td>
                  ))}
                </tr>
              );
            })}
            {!sets.length && (
              <tr>
                <td colSpan={5} className="muted">
                  {t('cs.noSets')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/** Dates an actor can't shoot: chips to remove, a date box to add. */
function Unavailable(props: { dates: string[]; onChange: (dates: string[]) => void }) {
  return (
    <div className="chips">
      {props.dates.map((d) => (
        <span key={d} className="chip unavailable">
          {fromISO(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}
          <button className="chip-btn no" onClick={() => props.onChange(props.dates.filter((x) => x !== d))} aria-label={t('cs.removeDate')}>
            ×
          </button>
        </span>
      ))}
      <input
        type="date"
        className="cs-field"
        value=""
        onChange={(e) => {
          const d = e.target.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !props.dates.includes(d)) props.onChange([...props.dates, d].sort());
        }}
        aria-label={t('cs.addDate')}
        title={t('cs.addDate')}
      />
    </div>
  );
}
