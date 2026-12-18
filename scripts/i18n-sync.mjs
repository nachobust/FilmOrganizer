// Keeps every translation in src/locales in step with en.json, the reference file:
// adds the texts a translation is missing (empty, so they show in English until translated),
// removes texts the app no longer uses, and puts them in en.json's order. Texts that depend on a
// number (keys ending in _one / _other) get the forms that language uses: Chinese only _other,
// Polish _one, _few, _many and _other, and so on.
// Run it after adding or changing texts in en.json:   npm run i18n:sync
// To start a new language:                           npm run i18n:sync -- fr   (creates src/locales/fr.json)

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../src/locales/', import.meta.url));
const en = JSON.parse(readFileSync(dir + 'en.json', 'utf8'));
const keys = Object.keys(en).filter((k) => k !== '_language');
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const PLURAL = new RegExp(`^(.*)_(${FORMS.join('|')})$`);

/** en.json's keys as the language `code` needs them. */
function keysFor(code) {
  let used;
  try {
    used = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
  } catch {
    used = ['one', 'other'];
  }
  const out = [];
  for (const k of keys) {
    const m = k.match(PLURAL);
    if (!m) out.push(k);
    else if (m[2] === 'other') for (const f of FORMS) if (f === 'other' || used.includes(f)) out.push(`${m[1]}_${f}`);
  }
  return out;
}

for (const code of process.argv.slice(2)) {
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code)) throw new Error(`"${code}" is not a language code such as fr or pt-BR.`);
  if (!existsSync(`${dir}${code}.json`)) writeFileSync(`${dir}${code}.json`, JSON.stringify({ _language: '' }) + '\n');
}

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'en.json')) {
  const old = JSON.parse(readFileSync(dir + file, 'utf8'));
  const wanted = keysFor(file.replace(/\.json$/, ''));
  const next = { _language: old._language ?? '' };
  for (const k of wanted) next[k] = typeof old[k] === 'string' ? old[k] : '';
  const gone = Object.keys(old).filter((k) => k !== '_language' && !(k in next));
  writeFileSync(dir + file, JSON.stringify(next, null, 2) + '\n');
  const done = wanted.filter((k) => next[k].trim()).length;
  console.log(`${file}: ${done} of ${wanted.length} translated (${Math.floor((done / wanted.length) * 100)}%)${gone.length ? `, removed ${gone.length} unused` : ''}`);
}
