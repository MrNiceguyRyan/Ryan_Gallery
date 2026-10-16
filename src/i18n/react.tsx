// ── 中 / EN in the React islands ──
// The API every island uses (see src/i18n/runtime.ts for the architecture):
//
//   <T k="story.next" />                visible text: both languages in the
//                                       markup, CSS shows one (no flash, no
//                                       hydration mismatch, no re-render on a
//                                       toggle)
//   <T k="story.frames" vars={{ n }} /> with {placeholders}
//   <Bi en={c.name} zh={c.nameZh} />    a content field with a Chinese twin
//   const t = useT();  t('story.closeAria')
//                                       a string of ONE language — for an
//                                       aria-label, alt, title, or a string a
//                                       script measures. 'en' while hydrating,
//                                       the reader's language right after, and
//                                       again on every toggle.
//   const lang = useLang();             the same, as 'en' | 'zh'
//   <ZhScope>…</ZhScope>                a story (see below)
//
// Only the story speaks Chinese. Owner, 2026-10-16: 「中文翻译太奇怪了，只翻译
// 杂志内部的文字吧」 — 中 means "read the stories in Chinese"; the nav, the
// opening film, the entrance, the explorer, the maps and the other pages stay
// English. So the visible switch is scoped in CSS to a story container marked
// data-zh-scope (global.css), and the hooks here answer 'en' except inside a
// <ZhScope> provider (MagazineLayout, its lightbox). Only the 中/EN control
// itself reads the reader's setting directly (useReaderLang).
//
// Rule of thumb: a word the reader SEES is <T>/<Bi>; a word only a screen
// reader or a script reads is t(). Never branch markup structure on useLang()
// (the first client render is English by contract); branch text only.

import { createContext, Fragment, useCallback, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { tr, pick, type Key, type Vars } from './dict.ts';
import { getLang, subscribeLang, type Lang } from './lang.ts';

const serverLang = (): Lang => 'en';

/** The reader's setting: 'en' on the server and while hydrating (so the
 *  hydrated tree is the server's), then the stored one. Only the 中/EN
 *  control reads it; everything else asks useLang(). */
export function useReaderLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang, serverLang);
}

const ZhScopeContext = createContext(false);

/** A story: inside it, useLang/useT/usePick follow the reader's setting.
 *  (Its DOM root also carries zhScopeAttrs, so CSS shows its Chinese.) */
export function ZhScope({ children }: { children: ReactNode }) {
  return <ZhScopeContext.Provider value={true}>{children}</ZhScopeContext.Provider>;
}

/** The attributes of a story's DOM root, to spread on it inside <ZhScope>
 *  (none outside one): data-zh-scope, the CSS scope of the Chinese, and
 *  lang, so a screen reader and the Chinese type rules know its language. A
 *  portalled part of a story (its lightbox) carries them too. */
export function useZhScopeAttrs(): { 'data-zh-scope'?: ''; lang?: string } {
  const lang = useLang();
  if (!useContext(ZhScopeContext)) return {};
  return { 'data-zh-scope': '', lang: lang === 'zh' ? 'zh-Hans' : undefined };
}

/** The language a string here is in: the reader's inside a story
 *  (<ZhScope>), English everywhere else. */
export function useLang(): Lang {
  const reader = useReaderLang();
  return useContext(ZhScopeContext) ? reader : 'en';
}

/** t(key, vars) in the reader's language (see useLang for when). */
export function useT() {
  const lang = useLang();
  return useCallback((key: Key, vars?: Vars) => tr(lang, key, vars), [lang]);
}

/** A field with a Chinese twin, as one string (see useLang for when). */
export function usePick() {
  const lang = useLang();
  return useCallback((enText: string, zhText: string | null | undefined) => pick(lang, enText, zhText), [lang]);
}

/** Both languages of a visible string; CSS shows the reader's. Identical
 *  strings (a name, a figure) are printed once. */
export function Bi({ en, zh }: { en: ReactNode; zh?: ReactNode | null }) {
  const hasZh = zh != null && zh !== '' && !(typeof zh === 'string' && !zh.trim());
  if (!hasZh || (typeof en === 'string' && en === zh)) return <Fragment>{en}</Fragment>;
  return (
    <Fragment>
      <span data-l="en">{en}</span>
      <span data-l="zh" lang="zh-Hans">
        {zh}
      </span>
    </Fragment>
  );
}

/** A dictionary string, both languages in the markup. */
export function T({ k, vars }: { k: Key; vars?: Vars }) {
  return <Bi en={tr('en', k, vars)} zh={tr('zh', k, vars)} />;
}

/** A dictionary string with markup in it: each {slot} is filled, per
 *  language, by `slots[name](lang)` (plain {placeholders} come from `vars`).
 *  "A personal archive of {travel} and {thought}." with
 *  slots={{ travel: (l) => <em>{tr(l, 'explorer.idle.travel')}</em>, … }}.
 *  Both languages are in the markup, so a slot that carries a hook for a
 *  script (data-open-land, data-pass-from) is printed twice: find it with
 *  shownMatch() (src/i18n/lang.ts), never with a bare querySelector. */
export function TRich({ k, vars, slots }: { k: Key; vars?: Vars; slots: Record<string, (lang: Lang) => ReactNode> }) {
  const render = (lang: Lang) =>
    tr(lang, k, vars)
      .split(/(\{\w+\})/)
      .filter(Boolean)
      .map((piece, index) => {
        const slot = /^\{(\w+)\}$/.exec(piece)?.[1];
        return <Fragment key={index}>{slot && slots[slot] ? slots[slot](lang) : piece}</Fragment>;
      });
  return (
    <Fragment>
      <span data-l="en">{render('en')}</span>
      <span data-l="zh" lang="zh-Hans">
        {render('zh')}
      </span>
    </Fragment>
  );
}
