import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ single: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    rpc: () => ({ single: h.single }),
    from: () => ({ insert: h.insert }),
  }),
}))

import { __resetRateLimitForTests, getClientIp } from './rate-limit'
import { logSecurityEvent } from './security-log'
import { checkSharedRateLimit } from './shared-rate-limit'

const OPTS = { limit: 3, windowMs: 60_000 }
const hits = (n: number) => ({
  data: { hits: n, resets_at: new Date(Date.now() + 60_000).toISOString() },
  error: null,
})

beforeEach(() => {
  __resetRateLimitForTests()
  h.single.mockReset()
  h.insert.mockReset().mockResolvedValue({ error: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllEnvs())

describe('checkSharedRateLimit', () => {
  it('blocks and logs when other instances already used up the budget', async () => {
    h.single.mockResolvedValue(hits(4))
    const result = await checkSharedRateLimit('peek:1.2.3.4', OPTS)
    expect(result).toMatchObject({ success: false, remaining: 0 })
    expect(h.insert).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'rate_limited', detail: 'peek:1.2.3.4' }),
    )
  })

  it('allows the last request inside the budget', async () => {
    h.single.mockResolvedValue(hits(3))
    expect((await checkSharedRateLimit('a', OPTS)).success).toBe(true)
  })

  it('still enforces the local limit when the database is down', async () => {
    h.single.mockRejectedValue(new Error('down'))
    for (let i = 0; i < 3; i++) expect((await checkSharedRateLimit('b', OPTS)).success).toBe(true)
    expect((await checkSharedRateLimit('b', OPTS)).success).toBe(false)
  })
})

describe('logSecurityEvent', () => {
  it('stops writing after 5 events a minute from one source', async () => {
    for (let i = 0; i < 20; i++) await logSecurityEvent('webhook_bad_signature', { ip: '9.9.9.9' })
    expect(h.insert).toHaveBeenCalledTimes(5)
  })

  it('never throws when the database fails', async () => {
    h.insert.mockRejectedValue(new Error('down'))
    await expect(logSecurityEvent('role_denied', { userId: 'u' })).resolves.toBeUndefined()
  })
})

describe('getClientIp on Netlify', () => {
  const request = new Request('https://x.test', {
    headers: { 'x-real-ip': '6.6.6.6', 'x-nf-client-connection-ip': '1.1.1.1' },
  })
  it("trusts Netlify's own header over one the caller can set", () => {
    vi.stubEnv('SITE_ID', 'site')
    expect(getClientIp(request)).toBe('1.1.1.1')
  })
  it('ignores that header on other hosts', () => {
    vi.stubEnv('SITE_ID', '')
    expect(getClientIp(request)).toBe('6.6.6.6')
  })
})
