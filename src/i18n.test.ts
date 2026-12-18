import { afterEach, describe, expect, it } from 'vitest';
import en from './locales/en.json';
import { categoryName, LANGUAGES, setLanguage, systemLanguage, t, tn } from './i18n';

const files = import.meta.glob<{ default: Record<string, unknown> }>('./locales/*.json', { eager: true });
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
/** The English text a translated key stands for: plural forms match en.json's `_other`. */
const englishFor = (key: string): string | undefined =>
  (en as Record<string, string>)[key] ?? (en as Record<string, string>)[key.replace(/_(zero|one|two|few|many)$/, '_other')];

afterEach(() => {
  setLanguage('en');
});

describe('language files', () => {
  for (const [path, mod] of Object.entries(files)) {
    const name = path.replace('./locales/', '');
    it(`${name} only has texts that en.json has, with the same {placeholders}`, () => {
      for (const [key, value] of Object.entries(mod.default)) {
        expect(typeof value, `${name}: ${key}`).toBe('string');
        if (key === '_language') continue;
        const english = englishFor(key);
        expect(english, `${name}: "${key}" is not in en.json (run npm run i18n:sync)`).toBeDefined();
        if ((value as string).trim()) expect(placeholders(value as string), `${name}: ${key}`).toEqual(placeholders(english!));
      }
    });
  }

  it('lists English first, by its own name, fully translated', () => {
    expect(LANGUAGES[0]).toMatchObject({ code: 'en', name: 'English', done: 1 });
    expect(LANGUAGES.find((l) => l.code === 'zh-CN')?.name).toBe('简体中文');
  });
});

describe('t and tn', () => {
  it('fills in {names} and falls back to English for texts not translated', () => {
    setLanguage('zh-CN');
    expect(t('status.reviewed', { done: 3, total: 10 })).toBe('3/10 reviewed');
  });

  it('uses the plural rules of the language, and English ones for English texts', () => {
    expect(tn('count.scenes', 1)).toBe('1 scene');
    expect(tn('count.scenes', 4)).toBe('4 scenes');
    setLanguage('zh-CN');
    expect(tn('count.scenes', 1)).toBe('1 scene');
  });

  it('keeps an unknown choice on English', () => {
    expect(setLanguage('xx')).toBe('en');
  });
});

describe('systemLanguage', () => {
  const available = [
    { code: 'en', done: 1 },
    { code: 'zh-CN', done: 0.4 },
    { code: 'pt', done: 0.9 },
    { code: 'fr', done: 0 },
  ];

  it('matches the computer language exactly, by base language, or Simplified Chinese variants', () => {
    expect(systemLanguage(['zh-CN'], available)).toBe('zh-CN');
    expect(systemLanguage(['zh-Hans-CN'], available)).toBe('zh-CN');
    expect(systemLanguage(['zh'], available)).toBe('zh-CN');
    expect(systemLanguage(['pt-BR'], available)).toBe('pt');
  });

  it('never serves Traditional Chinese with the Simplified file', () => {
    expect(systemLanguage(['zh-TW', 'en-US'], available)).toBe('en');
    expect(systemLanguage(['zh-Hant-HK'], available)).toBe('en');
  });

  it('skips languages with nothing translated yet, and falls back to English', () => {
    expect(systemLanguage(['fr-FR', 'pt-PT'], available)).toBe('pt');
    expect(systemLanguage(['fr-FR'], available)).toBe('en');
    expect(systemLanguage(['de-DE'], available)).toBe('en');
    expect(systemLanguage([], available)).toBe('en');
  });
});

describe('categoryName', () => {
  it('translates built-in categories and keeps names the user typed', () => {
    expect(categoryName({ id: 'props', name: 'Props' })).toBe('Props');
    expect(categoryName({ id: 'props', name: 'Hand props' })).toBe('Hand props');
    expect(categoryName({ id: 'custom-1', name: 'Drones' })).toBe('Drones');
  });
});
