import en from './en.json'
import hi from './hi.json'
import mr from './mr.json'

export type Locale = 'en' | 'hi' | 'mr'
export const DEFAULT_LOCALE: Locale = 'en'

type Dictionary = { readonly [key: string]: string | Dictionary }
type LeafKeys<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${LeafKeys<T[K]>}`
}[keyof T & string]

export type TranslationKey = LeafKeys<typeof en>
type Params = Readonly<Record<string, string | number>>

function flatten(dictionary: Dictionary, prefix = ''): [string, string][] {
  return Object.entries(dictionary).flatMap(([name, value]): [string, string][] => {
    const key = prefix + name
    return typeof value === 'string' ? [[key, value]] : flatten(value, key + '.')
  })
}

export function flattenTranslationKeys(dictionary: Dictionary): string[] {
  return flatten(dictionary).map(([key]) => key).sort()
}

const messages = {
  en: new Map(flatten(en)),
  hi: new Map(flatten(hi)),
  mr: new Map(flatten(mr)),
} satisfies Record<Locale, Map<string, string>>

const placeholder = /\{\{\s*([a-zA-Z_]\w*)\s*\}\}/g

export function extractPlaceholders(text: string): string[] {
  const names = Array.from(text.matchAll(placeholder), match => match[1])
  return [...new Set(names)].sort()
}

export function t(locale: Locale, key: TranslationKey, params?: Params): string {
  const selected = Object.hasOwn(messages, locale) ? messages[locale].get(key) : undefined
  const text = selected?.trim() ? selected : messages.en.get(key) ?? key
  if (!params) return text

  // A single callback pass keeps replacement characters and nested tokens literal.
  return text.replace(placeholder, (token, name: string) => {
    if (!Object.hasOwn(params, name)) return token
    const value = params[name]
    return typeof value === 'string' || typeof value === 'number' ? String(value) : token
  })
}

export function getLocalizedText(
  value: Partial<Record<Locale, string>>,
  locale: Locale,
): string {
  return value[locale]?.trim() || value.en?.trim() || ''
}
