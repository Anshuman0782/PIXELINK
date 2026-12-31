/** Every language offered, with the typeface that can set its script. */
export interface Language { code: string; name: string; native: string; script: Script; voice: string }
export type Script = 'latin' | 'greek' | 'cyrillic' | 'devanagari' | 'bengali' | 'arabic' | 'hebrew' | 'jp' | 'sc' | 'tc' | 'kr' | 'tamil' | 'telugu' | 'gujarati' | 'kannada' | 'malayalam' | 'thai';

const L = (code: string, name: string, native: string, script: Script = 'latin', voice = code): Language => ({ code, name, native, script, voice });
export const LANGUAGES: Language[] = [
  L('en', 'English', 'English'), L('hi', 'Hindi', 'हिन्दी', 'devanagari'), L('bn', 'Bengali', 'বাংলা', 'bengali'), L('ar', 'Arabic', 'العربية', 'arabic'), L('ja', 'Japanese', '日本語', 'jp'),
  L('zh-Hans', 'Chinese', '中文', 'sc', 'zh-CN'), L('es', 'Spanish', 'Español'), L('fr', 'French', 'Français'), L('ko', 'Korean', '한국어', 'kr'), L('ru', 'Russian', 'Русский', 'cyrillic'),
  L('ta', 'Tamil', 'தமிழ்', 'tamil'), L('te', 'Telugu', 'తెలుగు', 'telugu'), L('mr', 'Marathi', 'मराठी', 'devanagari'), L('gu', 'Gujarati', 'ગુજરાતી', 'gujarati'), L('kn', 'Kannada', 'ಕನ್ನಡ', 'kannada'), L('ml', 'Malayalam', 'മലയാളം', 'malayalam'), L('ur', 'Urdu', 'اردو', 'arabic'),
  L('de', 'German', 'Deutsch'), L('pt', 'Portuguese', 'Português'), L('it', 'Italian', 'Italiano'), L('tr', 'Turkish', 'Türkçe'), L('el', 'Greek', 'Ελληνικά', 'greek'), L('he', 'Hebrew', 'עברית', 'hebrew'), L('fa', 'Persian', 'فارسی', 'arabic'),
  L('th', 'Thai', 'ไทย', 'thai'), L('vi', 'Vietnamese', 'Tiếng Việt'), L('id', 'Indonesian', 'Bahasa Indonesia'), L('uk', 'Ukrainian', 'Українська', 'cyrillic'), L('pl', 'Polish', 'Polski'), L('nl', 'Dutch', 'Nederlands'), L('sv', 'Swedish', 'Svenska'), L('zh-Hant', 'Chinese (Traditional)', '繁體中文', 'tc', 'zh-TW'),
];
export const language = (code: string) => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
export const FIRST_LANGUAGES = ['en', 'hi', 'bn', 'ar', 'ja', 'zh-Hans', 'es', 'fr', 'ko', 'ru'];
export const isRTL = (s: Script) => s === 'arabic' || s === 'hebrew';

/** Works out what someone is typing from its script; Latin letters say nothing, so the current choice stays. */
export function guessSource(text: string, current: string): string {
  const has = (r: RegExp) => r.test(text);
  if (has(/[\u3040-\u30ff]/)) return 'ja';
  if (has(/[\uac00-\ud7af]/)) return 'ko';
  if (has(/[\u4e00-\u9fff]/)) return ['zh-Hans', 'zh-Hant', 'ja'].includes(current) ? current : 'zh-Hans';
  if (has(/[\u0980-\u09ff]/)) return 'bn';
  if (has(/[\u0900-\u097f]/)) return current === 'mr' ? 'mr' : 'hi';
  if (has(/[\u0600-\u06ff]/)) return ['ur', 'fa'].includes(current) ? current : has(/[ٹڈڑںے]/) ? 'ur' : has(/[پچژگ]/) ? 'fa' : 'ar';
  if (has(/[\u0590-\u05ff]/)) return 'he';
  if (has(/[\u0b80-\u0bff]/)) return 'ta';
  if (has(/[\u0c00-\u0c7f]/)) return 'te';
  if (has(/[\u0a80-\u0aff]/)) return 'gu';
  if (has(/[\u0c80-\u0cff]/)) return 'kn';
  if (has(/[\u0d00-\u0d7f]/)) return 'ml';
  if (has(/[\u0e00-\u0e7f]/)) return 'th';
  if (has(/[\u0370-\u03ff]/)) return 'el';
  if (has(/[іїєґ]/i)) return 'uk';
  if (has(/[\u0400-\u04ff]/)) return current === 'uk' ? 'uk' : 'ru';
  return language(current).script === 'latin' ? current : 'en';
}

/** Splits a sentence into the pieces that become single tiles of the artwork. */
export function wordsOf(text: string, code: string): string[] {
  const clean = (s: string) => s.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
  if (!['ja', 'zh-Hans', 'zh-Hant', 'th'].includes(code)) return text.normalize('NFC').split(/[\s\u2014/]+/).map(clean).filter(Boolean);
  const out: string[] = [];
  for (const part of text.normalize('NFC').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)) {
    const seg = 'Segmenter' in Intl ? Array.from(new Intl.Segmenter(code, { granularity: 'word' }).segment(part), (s) => s.segment) : part.match(/.{1,3}/gu) ?? [];
    const words: string[] = [];
    for (const s of seg) {
      const last = words[words.length - 1];
      // Japanese endings and particles stay with the word they belong to; lone Chinese characters pair up.
      const joins = last !== undefined && (code === 'ja' ? /^[\u3040-\u309f]+$/.test(s) && s.length <= 3 && [...last].length < 6 : code === 'th' ? false : [...last].length === 1 && [...s].length <= 2);
      if (joins) words[words.length - 1] = last + s; else words.push(s);
    }
    out.push(...words);
  }
  return out;
}
