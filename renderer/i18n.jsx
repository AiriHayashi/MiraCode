import React, { createContext, useContext, useEffect, useState } from 'react';
import defaults from '../locales/ja.json';

const LocaleContext = createContext({ id: '', locale: 'ja', messages: {} });

export function LocaleProvider({ children }) {
  const [locale, setLocale] = useState({ id: '', locale: 'ja', messages: {} });
  useEffect(() => {
    let live = true;
    const reload = () => window.mira?.readLocale?.().then(value => {
      if (live && value) setLocale(value);
    }).catch(console.warn);
    reload();
    const off = window.mira?.onLocaleChanged?.(reload);
    return () => { live = false; off?.(); };
  }, []);
  useEffect(() => { document.documentElement.lang = locale.locale; }, [locale.locale]);
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const locale = useContext(LocaleContext);
  return { ...locale, t: (key, values) => {
    const message = locale.messages[key] ?? defaults[key] ?? key;
    return message.replace(/\{(\d+)\}/g, (token, index) => values?.[index] ?? token);
  } };
}
