// The one HTTP call to Anthropic, with the limits that keep a generation from
// hanging or coming back cut off. Pure TypeScript with no Deno APIs (the key is
// passed in) so it can be unit-tested from the Vite side
// (src/lib/anthropicRequest.test.ts) as well as imported by provider.ts.

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'

export type AnthropicMessage = {
  role: 'user' | 'assistant'
  content: string
}

export type AnthropicCallOptions = {
  model: string
  system?: string
  messages: AnthropicMessage[]
  maxTokens?: number
  /** JSON schema the reply must match. The API then guarantees valid JSON. */
  schema?: Record<string, unknown>
  /** For replies long enough to need more than the usual minute. */
  timeoutMs?: number
  /** For calls where the judgment matters more than the speed. */
  effort?: 'low' | 'medium'
}

// max_tokens covers the model's thinking AND its answer. Sonnet thinks by
// default, so a tight limit gets spent on thinking and the answer is cut off
// partway or never starts. That was the cause of vision generations hanging and
// failing: every reply is now given far more room than it needs, and effort is
// held low so little of it goes to thinking.
const DEFAULT_MAX_TOKENS = 16_000
const EFFORT = 'low'

const REQUEST_TIMEOUT_MS = 60_000
// Overloaded, rate-limited, or a passing server error: worth waiting out.
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504, 529])
const RETRY_DELAYS_MS = [2_000, 6_000]
// A request that timed out already cost a minute, so it gets one more go only.
const MAX_NETWORK_RETRIES = 1

export function buildRequestBody({ model, system, messages, maxTokens = DEFAULT_MAX_TOKENS, schema, effort = EFFORT }: AnthropicCallOptions): Record<string, unknown> {
  const body: Record<string, unknown> = { model, max_tokens: maxTokens, messages }

  if (system) {
    // Prompt caching (spec §4) for the shared Reimagine/Do/Unlearn/Evolve
    // framework language and tone guidelines — keeps repeated synthesis
    // calls cheap at scale.
    body.system = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }]
  }

  const outputConfig: Record<string, unknown> = {}
  // Haiku 4.5 (classification) rejects `effort`.
  if (!model.includes('haiku')) outputConfig.effort = effort
  if (schema) outputConfig.format = { type: 'json_schema', schema }
  if (Object.keys(outputConfig).length > 0) body.output_config = outputConfig

  return body
}

type Dependencies = {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export async function requestText(
  apiKey: string,
  options: AnthropicCallOptions,
  { fetchImpl = fetch, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: Dependencies = {}
): Promise<string> {
  const body = JSON.stringify(buildRequestBody(options))
  let statusRetries = 0
  let networkRetries = 0

  while (true) {
    let status: number
    let payload: string
    try {
      const response = await fetchImpl(ANTHROPIC_API_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body,
        signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
      })
      status = response.status
      payload = await response.text()
    } catch (err) {
      if (networkRetries >= MAX_NETWORK_RETRIES) {
        throw new Error(`Anthropic request failed: ${err instanceof Error ? err.message : String(err)}`)
      }
      networkRetries++
      await sleep(RETRY_DELAYS_MS[0])
      continue
    }

    if (status >= 200 && status < 300) return readText(JSON.parse(payload))

    if (!RETRYABLE_STATUS.has(status) || statusRetries >= RETRY_DELAYS_MS.length) {
      throw new Error(`Anthropic API error (${status}): ${payload}`)
    }
    await sleep(RETRY_DELAYS_MS[statusRetries])
    statusRetries++
  }
}

function readText(data: { content?: { type: string; text?: string }[]; stop_reason?: string }): string {
  // A cut-off or declined reply is never usable, so say which it was instead
  // of letting it fail later as unparseable JSON.
  if (data.stop_reason === 'max_tokens' || data.stop_reason === 'refusal') {
    throw new Error(`Anthropic response was not usable (stop_reason: ${data.stop_reason})`)
  }
  const textBlock = data.content?.find((block) => block.type === 'text')
  if (!textBlock?.text) {
    const blockTypes = (data.content ?? []).map((block) => block.type).join(', ') || 'none'
    throw new Error(`Anthropic response contained no text block (stop_reason: ${data.stop_reason ?? 'unknown'}, blocks: ${blockTypes})`)
  }
  return textBlock.text
}
