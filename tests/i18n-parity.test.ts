import { describe, expect, expectTypeOf, it } from 'vitest'
import markets from '../data/markets.json'
import rates from '../data/rates-seed.json'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import {
  DEFAULT_LOCALE,
  extractPlaceholders,
  flattenTranslationKeys,
  getLocalizedText,
  t,
  type Locale,
  type TranslationKey,
} from '../src/i18n'
import type { OrderDraft } from '../src/types'

const dictionaries = { en, hi, mr }
const namespaces = [
  'app', 'agent', 'nav', 'common', 'market', 'rates', 'badges', 'basket',
  'trends', 'vendors', 'whatsapp', 'manage', 'validation', 'errors',
]

// Inspect raw JSON independently of t() so fallback cannot hide missing translations.
function inspectTree(node: unknown, path: string, leaves: Map<string, string>) {
  if (typeof node === 'string') {
    expect(node.trim(), path).not.toBe('')
    expect(node, path).toBe(node.trim())
    leaves.set(path, node)
    return
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    throw new Error(`Invalid translation at ${path}`)
  }
  expect(Object.keys(node).length, path).toBeGreaterThan(0)
  for (const [key, value] of Object.entries(node)) {
    expect(key, path).toMatch(/^[a-zA-Z_]\w*$/)
    inspectTree(value, path ? `${path}.${key}` : key, leaves)
  }
}

function leafValues(dictionary: unknown) {
  const leaves = new Map<string, string>()
  inspectTree(dictionary, '', leaves)
  return leaves
}

describe('translation dictionaries', () => {
  it('matches the order draft locales and defaults to English', () => {
    expectTypeOf<Locale>().toEqualTypeOf<OrderDraft['locale']>()
    expect(DEFAULT_LOCALE).toBe('en')
  })

  it('derives only leaf paths from the English dictionary', () => {
    expectTypeOf<'market.tiers.main_mandi'>().toExtend<TranslationKey>()
    expectTypeOf<'market.tiers'>().not.toExtend<TranslationKey>()
    expect(flattenTranslationKeys({ a: { b: { c: 'C' } }, d: 'D' })).toEqual(['a.b.c', 'd'])
  })

  it.each(Object.entries(dictionaries))('%s has all namespaces and only trimmed text leaves', (_, dict) => {
    expect(Object.keys(dict).sort()).toEqual([...namespaces].sort())
    const leaves = leafValues(dict)
    expect(flattenTranslationKeys(dict)).toEqual([...leaves.keys()].sort())
  })

  describe.each([['hi', hi], ['mr', mr]] as const)('%s parity with English', (_, dict) => {
    it('matches the recursive object structure, including intermediate keys', () => {
      function shape(value: unknown): unknown {
        if (typeof value === 'string') return 'leaf'
        return Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, shape(v)]))
      }
      expect(shape(dict)).toEqual(shape(en))
    })

    it('has no missing or extra flattened keys', () => {
      expect(flattenTranslationKeys(dict)).toEqual(flattenTranslationKeys(en))
    })

    it('uses the same placeholder names in each matching message', () => {
      const translated = leafValues(dict)
      for (const [key, text] of leafValues(en)) {
        expect(extractPlaceholders(translated.get(key)!), key).toEqual(extractPlaceholders(text))
      }
    })
  })
})

describe('translation lookup', () => {
  it('extracts distinct placeholder names regardless of order or spacing', () => {
    expect(extractPlaceholders('{{unit}} {{ count }} {{unit}}')).toEqual(['count', 'unit'])
  })

  it('selects the requested language for nested labels', () => {
    expect(t('en', 'market.select')).toBe('Select market')
    expect(t('hi', 'rates.wholesale')).toBe('थोक भाव')
    expect(t('mr', 'rates.retail')).toBe('किरकोळ भाव')
    expect(t('mr', 'vendors.availability.out_of_stock')).toBe('साठा संपला आहे')
  })

  it('interpolates a single parameter', () => {
    expect(t('en', 'rates.observedDate', { date: '28 Dec' })).toBe('Rate on 28 Dec')
  })

  it('interpolates several parameters on an order slip', () => {
    expect(t('mr', 'whatsapp.item', { name: 'कांदा', quantity: 1.5, unit: 'किलो' }))
      .toBe('कांदा — 1.5 किलो')
  })

  it('preserves unresolved tokens when some or all parameters are missing', () => {
    expect(t('hi', 'whatsapp.item', { name: 'प्याज' })).toBe('प्याज — {{quantity}} {{unit}}')
    expect(t('en', 'rates.markup')).toBe('Retail markup: {{percent}}%')
  })

  it('preserves numeric zero', () => {
    expect(t('en', 'rates.comparableCount', { count: 0 })).toBe('Comparable pairs: 0')
    expect(t('hi', 'rates.perKg', { price: 0 })).toBe('₹0/किलो')
  })

  it('keeps Devanagari, currency, replacement characters and embedded tokens literal', () => {
    const name = 'भेंडी ₹५० & १०% + $& $1 {{quantity}} 🥬'
    expect(t('mr', 'whatsapp.item', { name, quantity: 2, unit: 'किलो' }))
      .toBe(name + ' — 2 किलो')
  })

  it('ignores inherited parameter values', () => {
    const params = Object.create({ name: 'inherited' })
    expect(t('en', 'basket.add', params)).toBe('Add {{name}} to basket')
  })

  it('falls back to English for an unavailable runtime locale', () => {
    expect(t('unknown' as Locale, 'rates.markup', { percent: 25 })).toBe('Retail markup: 25%')
  })
})

describe('localized seed text', () => {
  it('reads the selected market and commodity names from the seed data', () => {
    const market = markets.markets.find(m => m.id === 'itwara-bazar')!
    const onion = rates.commodities.find(c => c.id === 'onion')!
    expect(getLocalizedText(market.name, 'hi')).toBe(market.name.hi)
    expect(getLocalizedText(onion.name, 'mr')).toBe(onion.name.mr)
  })

  it('falls back to English for missing, empty or whitespace-only translations', () => {
    expect(getLocalizedText({ en: 'Market' }, 'hi')).toBe('Market')
    expect(getLocalizedText({ en: 'Market', mr: '' }, 'mr')).toBe('Market')
    expect(getLocalizedText({ en: 'Market', hi: '   ' }, 'hi')).toBe('Market')
  })
})
