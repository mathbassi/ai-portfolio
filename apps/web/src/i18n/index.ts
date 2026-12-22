import type { Locale } from '@portfolio/shared';
import { createInstance, type i18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { messages, type Messages } from './messages';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: Messages };
  }
}

const instances = new Map<Locale, i18n>();

/** One ready instance per locale: the URL decides the language, on server and client alike. */
export function getI18n(locale: Locale): i18n {
  let instance = instances.get(locale);
  if (!instance) {
    instance = createInstance();
    void instance.use(initReactI18next).init({
      lng: locale,
      fallbackLng: false,
      initAsync: false,
      resources: { [locale]: { translation: messages[locale] } },
      interpolation: { escapeValue: false },
    });
    instances.set(locale, instance);
  }
  return instance;
}
