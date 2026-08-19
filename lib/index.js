/**
 * dsh-web-summary — a DeepSeek Harness Host tool plugin.
 *
 * Registers one model-callable tool, `fetch_page_summary`, that fetches a
 * public web page over HTTPS and returns its <title> plus a plain-text
 * summary of the visible content.
 *
 * This file is plain ESM JavaScript (no build step), so it works both when
 * installed from GitHub (`git` installs run `prepare` only) and from npm.
 */

/** Plugin identity used by the Cordis composition (matches cordis.patch.yml id). */
export const name = 'web-summary'

/** Hard dependency: the tool registry service (`ToolRuntime`, ctx key `tools`). */
export const inject = ['tools']

/**
 * Cordis plugin entry point. Called once when the bundle loads the plugin.
 * Every side effect (here: one tool registration) is owned by ctx and is
 * removed automatically when the plugin is stopped or unloaded.
 */
export function apply(ctx) {
  ctx.tools.register({
    name: 'fetch_page_summary',
    description:
      'Fetch a public web page over HTTPS and return its <title> and a plain-text summary of the visible content. Use it to read articles, documentation, or any public page the user asks about.',
    // Standard JSON Schema — the registry projects this verbatim to the model
    // (function-calling format). `required` is an array of property names.
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Absolute https:// URL of the public page to fetch.'
        },
        maxChars: {
          type: 'number',
          description:
            'Optional maximum number of characters of visible text to return. Defaults to 4000.'
        }
      },
      required: ['url']
    },
    output: {
      // The enforced JSON-Schema subset: type/properties/required/
      // additionalProperties/items/enum/const/oneOf. Must match what execute()
      // actually returns.
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          url: { type: 'string' },
          title: { type: 'string' },
          summary: { type: 'string' },
          truncated: { type: 'boolean' }
        },
        required: ['url', 'title', 'summary', 'truncated']
      },
      // Renders the tool result into the model-visible message content.
      render: (_args, value) => [
        { type: 'text', text: `## ${value.title}\n\n${value.summary}` }
      ]
    },
    timeoutMs: 15000,
    // The business logic. `args` are the model-provided arguments; `exec`
    // carries the read-only AbortSignal plus agent/session context.
    async execute(args, exec) {
      const url = String(args.url ?? '').trim()
      const maxChars =
        typeof args.maxChars === 'number' && Number.isFinite(args.maxChars)
          ? Math.max(1, Math.floor(args.maxChars))
          : 4000
      if (!/^https:\/\/[^/\s]+/i.test(url)) {
        throw new Error(`fetch_page_summary: expected an https:// URL, got "${url}"`)
      }
      exec.signal.throwIfAborted()
      const response = await fetch(url, {
        redirect: 'follow',
        signal: exec.signal,
        headers: {
          'user-agent': 'dsh-web-summary/0.1.0 (https://github.com/YOUR_GITHUB_ACCOUNT/dsh-web-summary)'
        }
      })
      if (!response.ok) {
        throw new Error(`fetch_page_summary: HTTP ${response.status} ${response.statusText} for ${url}`)
      }
      const html = await response.text()
      const title = extractTitle(html) || url
      const text = extractVisibleText(html)
      const truncated = text.length > maxChars
      return {
        url,
        title,
        summary: truncated ? text.slice(0, maxChars) : text,
        truncated
      }
    }
  })
}

/** Pull the <title> element content out of raw HTML, entity-decoded. */
function extractTitle(html) {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? decodeHtmlEntities(match[1]).replace(/\s+/g, ' ').trim() : ''
}

/** Strip script/style/tags and collapse whitespace to plain visible text. */
function extractVisibleText(html) {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim()
}

/** Decode the common named entities and numeric character references. */
function decodeHtmlEntities(text) {
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    copy: '©',
    reg: '®',
    trade: '™',
    hellip: '…',
    mdash: '—',
    ndash: '–'
  }
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity[0] === '#') {
      const code =
        entity[1] === 'x' || entity[1] === 'X'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return named[entity] ?? match
  })
}
