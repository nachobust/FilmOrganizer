// Interface languages. Every piece of text the app shows lives in src/locales/<code>.json
// (en.json is the reference). Adding a language = adding a file there: it appears in the
// Language menu by itself. A text missing or empty in a translation falls back to English, so a
// partial translation never breaks anything. See "Translating the app" in the README.
//
// Exported files (PDF, Excel), the shooting plan's sheet labels and the breakdown keyword lists
// are not covered here: they follow the project or the script, not the app's language.

import en from './locales/en.json';
import { DEFAULT_CATEGORIES, type Category } from './model';

export type MessageKey = Exclude<keyof typeof en, '_language'>;
/** Keys written as `<base>_one` / `<base>_other` in the files, used through `tn`. */
export type PluralKey = { [K in MessageKey]: K extends `${infer B}_other` ? B : never }[MessageKey];
type Vars = Record<string, string | number>;
type Messages = Partial<Record<string, string>>;

export interface Language {
  /** File name without .json, e.g. "en" or "zh-CN" (a BCP 47 language tag). */
  code: string;
  /** The language's own name, from the file's "_language" entry. */
  name: string;
  /** Share of the English texts this file translates, 0 to 1. */
  done: number;
  messages: Messages;
}

const EN: Messages = en;
/** What a translation has to cover: every text, with a number-dependent text counted once by its `_other` form. */
const EN_KEYS = Object.keys(en).filter((k) => k !== '_language' && !/_(zero|one|two|few|many)$/.test(k));

const files = import.meta.glob<{ default: Messages }>('./locales/*.json', { eager: true });

/** Every language with a file, English first, then by code. */
export const LANGUAGES: Language[] = Object.entries(files)
  .map(([path, mod]) => {
    const code = path.replace(/^.*\/([^/]+)\.json$/, '$1');
    const messages = mod.default;
    const done = EN_KEYS.filter((k) => typeof messages[k] === 'string' && messages[k]!.trim() !== '').length / EN_KEYS.length;
    return { code, name: messages._language?.trim() || code, done, messages };
  })
  .sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.code.localeCompare(b.code)));

const byCode = (code: string) => LANGUAGES.find((l) => l.code.toLowerCase() === code.toLowerCase());

/** Chinese written in Traditional characters, which a Simplified (zh-CN) file doesn't serve. */
const TRADITIONAL = /^zh-(hant|tw|hk|mo)\b/i;

/**
 * The first of the computer's preferred languages that the app has a started translation for,
 * else English. "zh", "zh-Hans" and "zh-SG" are served by zh-CN; "pt-BR" by "pt" and so on.
 */
export function systemLanguage(
  preferred: readonly string[] = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]),
  available: Pick<Language, 'code' | 'done'>[] = LANGUAGES,
): string {
  const find = (code: string) => available.find((l) => l.code.toLowerCase() === code.toLowerCase());
  const usable = <L extends Pick<Language, 'code' | 'done'>>(l: L | undefined) => (l && (l.code === 'en' || l.done > 0) ? l : undefined);
  for (const tag of preferred) {
    if (!tag) continue;
    const exact = usable(find(tag));
    if (exact) return exact.code;
    const base = tag.split('-')[0].toLowerCase();
    if (base === 'zh' && TRADITIONAL.test(tag)) continue;
    const same = usable(find(base)) ?? available.find((l) => l.code.split('-')[0].toLowerCase() === base && usable(l));
    if (same) return same.code;
  }
  return 'en';
}

const KEY = 'filmorganizer.language';

/** The saved choice: a language code, or "auto" to follow the computer. */
export function loadLanguageChoice(): string {
  try {
    const saved = localStorage.getItem(KEY);
    return saved && (saved === 'auto' || byCode(saved)) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveLanguageChoice(choice: string) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Storage unavailable: the app follows the computer's language next time.
  }
}

let current: Language = byCode('en')!;

/** The language in use, e.g. "zh-CN". */
export const language = () => current.code;

/** Switches every later `t` call to `choice` ("auto" or a code) and returns the code in use. */
export function setLanguage(choice: string): string {
  current = byCode(choice === 'auto' ? systemLanguage() : choice) ?? byCode('en')!;
  if (typeof document !== 'undefined') document.documentElement.lang = current.code;
  return current.code;
}

const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;

const lookup = (key: string): string | undefined => {
  const own = current.messages[key];
  return typeof own === 'string' && own.trim() !== '' ? own : EN[key];
};

/** The text for `key` in the current language (English if not translated), with {name} filled from `vars`. */
export function t(key: MessageKey, vars?: Vars): string {
  return fill(lookup(key) ?? key, vars);
}

/**
 * Like `t` for a text that depends on a number: uses `<key>_one` or `<key>_other` (and `_few`,
 * `_many`… where a language has them) by the current language's plural rules. {count} is the number.
 */
export function tn(key: PluralKey, count: number, vars?: Vars): string {
  const form = (code: string) => {
    try {
      return new Intl.PluralRules(code).select(count);
    } catch {
      return 'other'; // Unknown language tag: "other" is always present.
    }
  };
  const own = (k: string) => {
    const s = current.messages[k];
    return typeof s === 'string' && s.trim() !== '' ? s : undefined;
  };
  // Not translated yet: the English sentence, with English plural rules ("1 scene", "2 scenes").
  const text = own(`${key}_${form(current.code)}`) ?? own(`${key}_other`) ?? EN[`${key}_${form('en')}`] ?? EN[`${key}_other`] ?? key;
  return fill(text, { count, ...vars });
}

setLanguage(loadLanguageChoice());

/**
 * A breakdown category's name on screen. The built-in categories keep their English name in the
 * project file and show translated; a name the user typed or changed shows as typed.
 */
export function categoryName(cat: Pick<Category, 'id' | 'name'>): string {
  const builtIn = DEFAULT_CATEGORIES.find((c) => c.id === cat.id);
  return builtIn && builtIn.name === cat.name ? t(`category.${builtIn.id}` as MessageKey) : cat.name;
}

/** Locale for dates and numbers on screen: English keeps the formats the app always used. */
export const dateLocale = (english = 'en-US') => (current.code === 'en' ? english : current.code);
