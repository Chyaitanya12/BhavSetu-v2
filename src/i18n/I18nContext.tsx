import { useEffect, useState, type ReactNode } from 'react'
import { OrderDraftSchema } from '../lib/schemas'
import { DEFAULT_LOCALE, t, type Locale } from './index'
import { I18nContext } from './useI18n'

const localeKey = 'bhavsetu:v1:locale'

function readLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(localeKey)
    return OrderDraftSchema.shape.locale.safeParse(stored).data ?? DEFAULT_LOCALE
  } catch {
    return DEFAULT_LOCALE
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState(readLocale)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  function setLocale(next: Locale) {
    updateLocale(next)
    try {
      window.localStorage.setItem(localeKey, next)
    } catch {
      // The selected language stays usable in memory when storage is unavailable.
    }
  }

  return (
    <I18nContext.Provider value={{ locale, setLocale, t: (key, params) => t(locale, key, params) }}>
      {children}
    </I18nContext.Provider>
  )
}
