import { describe, expect, it, vi } from 'vitest'
import { buildRequestBody, requestText } from '../../supabase/functions/_shared/ai/anthropic'

const options = { model: 'claude-sonnet-5', messages: [{ role: 'user' as const, content: 'hi' }] }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const ok = () => reply(200, { stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: 'done' }] })
const noSleep = () => Promise.resolve()

function run(...responses: (() => Response)[]) {
  const fetchImpl = vi.fn(async () => {
    const next = responses.shift()
    if (!next) throw new Error('unexpected extra request')
    return next()
  })
  return { fetchImpl, result: requestText('key', options, { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: noSleep }) }
}

describe('buildRequestBody', () => {
  // Sonnet's thinking counts against max_tokens; a tight limit cut replies off.
  it('keeps thinking small and leaves plenty of room for the answer', () => {
    const body = buildRequestBody(options)
    expect(body.max_tokens).toBe(16_000)
    expect(body.output_config).toEqual({ effort: 'low' })
  })

  it('sends no effort to Haiku, which rejects it', () => {
    expect(buildRequestBody({ ...options, model: 'claude-haiku-4-5-20251001', maxTokens: 256 }).output_config).toBeUndefined()
  })

  it('asks for schema-valid JSON when given a schema', () => {
    const schema = { type: 'object' }
    expect(buildRequestBody({ ...options, schema }).output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema } })
  })
})

describe('requestText', () => {
  it('returns the answer text, skipping any thinking block', async () => {
    await expect(run(ok).result).resolves.toBe('done')
  })

  it('waits out an overloaded server', async () => {
    const { result, fetchImpl } = run(() => reply(529, {}), () => reply(429, {}), ok)
    await expect(result).resolves.toBe('done')
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('stops after two retries', async () => {
    const busy = () => reply(529, {})
    await expect(run(busy, busy, busy).result).rejects.toThrow('529')
  })

  it('does not retry a request that is wrong', async () => {
    const { result, fetchImpl } = run(() => reply(400, { error: 'bad' }))
    await expect(result).rejects.toThrow('400')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('retries a dropped or timed-out connection once', async () => {
    const drop = () => {
      throw new Error('timed out')
    }
    await expect(run(drop, ok).result).resolves.toBe('done')
    await expect(run(drop, drop).result).rejects.toThrow('timed out')
  })

  it('rejects a reply that was cut off', async () => {
    const cutOff = () => reply(200, { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"half' }] })
    await expect(run(cutOff).result).rejects.toThrow('max_tokens')
  })
})
