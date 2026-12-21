import { describe, expect, it } from 'vitest'
import { providerHttpError } from './shared'

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('providerHttpError', () => {
  it('keeps the provider message from an object body', async () => {
    const err = await providerHttpError('P', json({ error: { message: 'bad model' } }, 400))
    expect(err.message).toContain('bad model')
  })

  it('keeps the provider message from a Gemini-style array body', async () => {
    const err = await providerHttpError(
      'P',
      json([{ error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT' } }], 400),
    )
    expect(err.message).toContain('API key not valid.')
    expect(err.code).toBe('provider_error')
  })
})
