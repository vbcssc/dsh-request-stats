/**
 * A price is a bare number until its currency is stated.
 *
 * The code decides the symbol, so a config naming one currency cannot print
 * another's sign. That matters most where symbols collide: `¥` is both the yuan
 * and the yen, which is why the code travels alongside the symbol.
 */

import { describe, expect, it } from 'vitest'
import { resolveCurrency } from '../src/types.ts'

describe('currency', () => {
  it('prints the conventional symbol for a known code', () => {
    expect(resolveCurrency('USD')).toEqual({ symbol: '$', code: 'USD' })
    expect(resolveCurrency('CNY')).toEqual({ symbol: '¥', code: 'CNY' })
  })

  it('accepts lower case and surrounding space', () => {
    expect(resolveCurrency('  eur ')).toEqual({ symbol: '€', code: 'EUR' })
  })

  it('prefixes an amount with the code when it has no conventional symbol', () => {
    // Better an unfamiliar but unambiguous prefix than a symbol borrowed from
    // another currency.
    expect(resolveCurrency('XYZ')).toEqual({ symbol: 'XYZ', code: 'XYZ' })
  })

  it('falls back to the default for a value that is not a code', () => {
    expect(resolveCurrency('')).toEqual({ symbol: '$', code: 'USD' })
    expect(resolveCurrency('dollars')).toEqual({ symbol: '$', code: 'USD' })
    expect(resolveCurrency('12')).toEqual({ symbol: '$', code: 'USD' })
  })

  it('falls back when the configuration is absent entirely', () => {
    expect(resolveCurrency(undefined)).toEqual({ symbol: '$', code: 'USD' })
  })
})
