import { describe, expect, it } from 'vitest'
import { extractPromoCode } from './promo-code-tag'

describe('extractPromoCode', () => {
  it('reads the bracketed code from a CTWA prefill', () => {
    expect(extractPromoCode('Saya mau info promo MMFU & Ultherapy hemat hingga 60% - MAC Medan [US60]')).toBe('US60')
    expect(extractPromoCode('... - MU THM [mfme]')).toBe('MFME')
  })

  it('ignores messages without a code', () => {
    expect(extractPromoCode('Hai Miracle Clinic Medan, saya tertarik dengan Promo YES')).toBeNull()
    expect(extractPromoCode('[harga berapa ya kak?]')).toBeNull()
    expect(extractPromoCode(null)).toBeNull()
  })
})
