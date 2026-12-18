import { useEffect, useRef, useState } from 'react';
import {
  aiUnavailable,
  breakdownBrief,
  briefMaxChars,
  estimateBrief,
  estimateRun,
  listModels,
  PROVIDERS,
  providerSettings,
  runAIBreakdown,
  type AISettings,
  type BriefScene,
  type ProviderId,
  type ProviderSettings,
} from '../ai';
import type { Project } from '../model';
import type { Suggestion } from '../rules';
import { language, t, tn } from '../i18n';

/** Thousands separators in the interface language (English keeps 12,345). */
const num = (n: number) => n.toLocaleString(language() === 'en' ? 'en-US' : language());

const IDS = Object.keys(PROVIDERS) as ProviderId[];
/** Value of the "Type a name…" entry in the model list. */
const TYPE_OWN = '__type-own__';

export function AISettingsModal(props: { settings: AISettings; onSave: (s: AISettings) => void; onClose: () => void }) {
  const [provider, setProvider] = useState<ProviderId | null>(props.settings.provider);
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, ProviderSettings>>>(() =>
    Object.fromEntries(IDS.map((id) => [id, providerSettings(props.settings, id)])),
  );
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  /** Typing a model name by hand instead of picking one from the loaded list. */
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    setModels([]);
    setStatus(null);
    setTyping(false);
  }, [provider]);

  const info = provider ? PROVIDERS[provider] : null;
  const cfg = provider ? drafts[provider]! : null;
  const set = (patch: Partial<ProviderSettings>) =>
    provider && setDrafts({ ...drafts, [provider]: { ...cfg!, ...patch } });

  const test = async () => {
    if (!provider || !cfg) return;
    setTesting(true);
    setStatus(null);
    try {
      const ids = await listModels(provider, cfg);
      setModels(ids);
      if (!cfg.model && ids.length) set({ model: ids[0] });
      setStatus({ ok: true, text: tn('ai.connected', ids.length) });
    } catch (e) {
      setStatus({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  const save = () => {
    props.onSave({ provider, providers: { ...props.settings.providers, ...drafts } });
    props.onClose();
  };

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <form
        className="modal wide"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h3>{t('ai.title')}</h3>
        <p className="modal-text">{t('ai.intro')}</p>
        <label>
          {t('ai.provider')}
          <select value={provider ?? ''} onChange={(e) => setProvider((e.target.value || null) as ProviderId | null)}>
            <option value="">{t('ai.off')}</option>
            {IDS.map((id) => (
              <option key={id} value={id}>
                {PROVIDERS[id].label}
              </option>
            ))}
          </select>
        </label>
        {info && cfg && (
          <>
            <p className="modal-text">
              {t(`ai.help.${provider!}`)}{' '}
              {info.keyUrl && (
                <a href={info.keyUrl} target="_blank" rel="noreferrer">
                  {t('ai.getKey')}
                </a>
              )}
            </p>
            {info.kind === 'openai' && (info.local || provider === 'custom') && (
              <label>
                {t('ai.serverUrl')}
                <input
                  value={cfg.baseUrl}
                  onChange={(e) => set({ baseUrl: e.target.value })}
                  placeholder="https://…/v1"
                  spellCheck={false}
                />
              </label>
            )}
            {(info.needsKey || provider === 'custom') && (
              <label>
                {provider === 'custom' ? t('ai.apiKeyOptional') : t('ai.apiKey')}
                <input
                  type="password"
                  value={cfg.apiKey}
                  onChange={(e) => set({ apiKey: e.target.value })}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            )}
            {(info.needsKey || provider === 'custom') && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={cfg.rememberKey !== false}
                  onChange={(e) => set({ rememberKey: e.target.checked })}
                />
                {t('ai.rememberKey')}
              </label>
            )}
            <div className="field-row end">
              <label>
                {t('ai.model')}
                {models.length && !typing ? (
                  // Once the models are loaded, every one of them stays in the list, whichever is chosen.
                  <select
                    value={models.includes(cfg.model) ? cfg.model : ''}
                    onChange={(e) => (e.target.value === TYPE_OWN ? setTyping(true) : set({ model: e.target.value }))}
                  >
                    {!models.includes(cfg.model) && <option value="">{cfg.model || t('ai.chooseModel')}</option>}
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    <option value={TYPE_OWN}>{t('ai.typeName')}</option>
                  </select>
                ) : (
                  <input
                    value={cfg.model}
                    onChange={(e) => set({ model: e.target.value })}
                    placeholder={models.length ? t('ai.modelName') : t('ai.modelPlaceholder')}
                    spellCheck={false}
                  />
                )}
              </label>
              {models.length > 0 && typing ? (
                <button type="button" onClick={() => setTyping(false)}>
                  {t('ai.pickFromList')}
                </button>
              ) : (
                <button type="button" onClick={test} disabled={testing}>
                  {testing ? t('ai.connecting') : models.length ? t('ai.reloadModels') : t('ai.testModels')}
                </button>
              )}
            </div>
            {status && <div className={status.ok ? 'form-ok' : 'form-error'}>{status.text}</div>}
            <p className="modal-text small">
              {info.local
                ? t('ai.local')
                : `${cfg.rememberKey !== false ? t('ai.keyStored') : t('ai.keyMemory')} ${t('ai.keySentTo', { provider: info.label })}`}
            </p>
          </>
        )}
        <div className="modal-actions">
          <span className="spacer" />
          <button type="button" onClick={props.onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="primary">
            {t('common.save')}
          </button>
        </div>
      </form>
    </div>
  );
}

type RunState =
  | { phase: 'ready' }
  | { phase: 'running'; done: number; total: number; received: number }
  | { phase: 'finished'; received: number; stopped: boolean }
  | { phase: 'failed'; received: number; message: string };

export function AIRunModal(props: {
  project: Project;
  sheetIds: string[];
  settings: AISettings;
  onSuggestions: (s: Suggestion[]) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  const { project, sheetIds, settings } = props;
  const [state, setState] = useState<RunState>({ phase: 'ready' });
  const abort = useRef<AbortController | null>(null);
  const problem = aiUnavailable(settings);
  const cfg = settings.provider ? providerSettings(settings, settings.provider) : null;
  const info = settings.provider ? PROVIDERS[settings.provider] : null;
  const [estimate] = useState(() => estimateRun(project, sheetIds, settings.provider));
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    let received = 0;
    setState({ phase: 'running', done: 0, total: estimate.requests, received });
    try {
      await runAIBreakdown(
        project,
        sheetIds,
        settings,
        ({ done, total, suggestions }) => {
          received += suggestions.length;
          props.onSuggestions(suggestions);
          setState({ phase: 'running', done, total, received });
        },
        ctrl.signal,
      );
      setState({ phase: 'finished', received, stopped: ctrl.signal.aborted });
    } catch (e) {
      if (ctrl.signal.aborted) setState({ phase: 'finished', received, stopped: true });
      else setState({ phase: 'failed', received, message: e instanceof Error ? e.message : String(e) });
    }
  };

  const scenes = tn('count.scenes', sheetIds.length);
  return (
    <div className="modal-overlay">
      <div className="modal wide">
        <h3>{t('ai.runTitle')}</h3>
        {problem ? (
          <>
            <p className="modal-text">{problem}</p>
            <div className="modal-actions">
              <span className="spacer" />
              <button onClick={props.onClose}>{t('common.close')}</button>
              <button className="primary" onClick={props.onOpenSettings}>
                {t('app.aiSettingsMenu')}
              </button>
            </div>
          </>
        ) : (
          <>
            <dl className="facts">
              <dt>{t('ai.provider')}</dt>
              <dd>
                {info!.label} · {cfg!.model}
              </dd>
              <dt>{t('ai.scenes')}</dt>
              <dd>{tn('ai.inRequests', estimate.requests, { scenes })}</dd>
              <dt>{t('ai.size')}</dt>
              <dd>{t('ai.sizeAnswers', { tokens: num(estimate.inputTokens) })}</dd>
              <dt>{t('ai.cost')}</dt>
              <dd>{costLine(settings)}</dd>
            </dl>
            {state.phase === 'running' && (
              <div className="progress">
                <div className="progress-bar" style={{ width: `${(state.done / Math.max(1, state.total)) * 100}%` }} />
                <span>
                  {t('ai.progress', { n: Math.min(state.done + 1, state.total), total: state.total, received: state.received })}
                </span>
              </div>
            )}
            {state.phase === 'finished' && (
              <p className="form-ok">
                {state.stopped ? t('ai.stopped') : t('ai.done')} {t('ai.received', { received: state.received })}
              </p>
            )}
            {state.phase === 'failed' && (
              <p className="form-error">
                {state.message}
                {state.received > 0 && ` ${t('ai.kept', { received: state.received })}`}
              </p>
            )}
            <div className="modal-actions">
              <button onClick={props.onOpenSettings} disabled={state.phase === 'running'}>
                {t('app.aiSettingsMenu')}
              </button>
              <span className="spacer" />
              {state.phase === 'running' ? (
                <button className="danger" onClick={() => abort.current?.abort()}>
                  {t('ai.stop')}
                </button>
              ) : (
                <button onClick={props.onClose}>{state.phase === 'ready' ? t('common.cancel') : t('common.close')}</button>
              )}
              {(state.phase === 'ready' || state.phase === 'failed') && (
                <button className="primary" onClick={start}>
                  {state.phase === 'failed' ? t('ai.tryAgain') : t('ai.breakDown', { scenes })}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const costLine = (settings: AISettings) => {
  const info = PROVIDERS[settings.provider!];
  if (info.local) return t('ai.costFree');
  if (settings.provider === 'custom') return t('ai.costService');
  return t('ai.costBilled', { provider: info.label });
};

/**
 * Shown when an imported file has no scene headings. Offers to have the AI read it as a
 * creative brief or treatment and propose the scenes to shoot.
 */
export function BriefModal(props: {
  title: string;
  text: string;
  settings: AISettings;
  onDone: (scenes: BriefScene[], by: string) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  const { title, text, settings } = props;
  const [state, setState] = useState<{ phase: 'ready' | 'running' } | { phase: 'failed'; message: string }>({
    phase: 'ready',
  });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const problem = aiUnavailable(settings);
  const maxChars = briefMaxChars(settings);
  const tooLong = text.length > maxChars;
  const cfg = settings.provider ? providerSettings(settings, settings.provider) : null;
  const words = text.split(/\s+/).filter(Boolean).length;

  const start = async () => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState({ phase: 'running' });
    try {
      const { scenes, by } = await breakdownBrief(text, settings, ctrl.signal);
      if (!ctrl.signal.aborted) props.onDone(scenes, by);
    } catch (e) {
      if (ctrl.signal.aborted) setState({ phase: 'ready' });
      else setState({ phase: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal wide">
        <h3>{t('brief.title')}</h3>
        <p className="modal-text">{t('brief.intro', { title })}</p>
        <blockquote className="brief-excerpt">
          {text.slice(0, 280)}
          {text.length > 280 ? '…' : ''}
        </blockquote>
        {problem ? (
          <>
            <p className="modal-text">
              {t('brief.needsAI')} {problem}
            </p>
            <div className="modal-actions">
              <span className="spacer" />
              <button onClick={props.onClose}>{t('common.close')}</button>
              <button className="primary" onClick={props.onOpenSettings}>
                {t('app.aiSettingsMenu')}
              </button>
            </div>
          </>
        ) : (
          <>
            <dl className="facts">
              <dt>{t('ai.provider')}</dt>
              <dd>
                {PROVIDERS[settings.provider!].label} · {cfg!.model}
              </dd>
              <dt>{t('brief.text')}</dt>
              <dd>{t('brief.words', { words: num(words) })}</dd>
              <dt>{t('ai.size')}</dt>
              <dd>{t('ai.sizeAnswer', { tokens: num(estimateBrief(text).inputTokens) })}</dd>
              <dt>{t('ai.cost')}</dt>
              <dd>{costLine(settings)}</dd>
            </dl>
            {state.phase === 'running' && (
              <div className="progress">
                <div className="progress-bar indeterminate" />
                <span>{t('brief.reading')}</span>
              </div>
            )}
            {tooLong && (
              <p className="form-error">
                {t(settings.provider && PROVIDERS[settings.provider].local ? 'brief.tooLongLocal' : 'brief.tooLong', {
                  size: Math.round(text.length / 1000),
                  limit: maxChars / 1000,
                })}
              </p>
            )}
            {state.phase === 'failed' && <p className="form-error">{state.message}</p>}
            <div className="modal-actions">
              <button onClick={props.onOpenSettings} disabled={state.phase === 'running'}>
                {t('app.aiSettingsMenu')}
              </button>
              <span className="spacer" />
              {state.phase === 'running' ? (
                <button className="danger" onClick={() => abort.current?.abort()}>
                  {t('ai.stop')}
                </button>
              ) : (
                <button onClick={props.onClose}>{t('common.cancel')}</button>
              )}
              {state.phase !== 'running' && (
                <button className="primary" onClick={start} disabled={tooLong}>
                  {state.phase === 'failed' ? t('ai.tryAgain') : t('brief.breakDown')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
