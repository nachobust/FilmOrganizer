import { LANGUAGES, systemLanguage, t } from '../i18n';

/** Picks the interface language: the computer's own, or one by hand. Applied at once. */
export default function LanguageModal(props: { choice: string; onChoose: (choice: string) => void; onClose: () => void }) {
  const auto = LANGUAGES.find((l) => l.code === systemLanguage());
  const label = (l: (typeof LANGUAGES)[number]) =>
    l.code === 'en' || l.done >= 1 ? l.name : t('language.partial', { name: l.name, percent: Math.floor(l.done * 100) });
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" role="dialog" aria-labelledby="language-title">
        <h3 id="language-title">{t('language.title')}</h3>
        <label>
          <select value={props.choice} onChange={(e) => props.onChoose(e.target.value)} aria-labelledby="language-title" autoFocus>
            <option value="auto">{t('language.auto', { name: auto?.name ?? 'English' })}</option>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {label(l)}
              </option>
            ))}
          </select>
        </label>
        <p className="modal-text small">{t('language.note')}</p>
        <div className="modal-actions">
          <span className="spacer" />
          <button className="primary" onClick={props.onClose}>
            {t('common.done')}
          </button>
        </div>
      </div>
    </div>
  );
}
