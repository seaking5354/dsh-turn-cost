/**
 * dsh-turn-cost — Host half.
 *
 * The browser already receives each completed Turn's exact provider-reported
 * token usage from `@deepseek-ai/dsh-token-meter` (the Turn footer's usage
 * pill). What it cannot know is this plugin's price table. The Host therefore
 * owns the configuration and publishes it once per Session as the `turnCost`
 * session projection; the Client half prices the Turn and renders the line.
 *
 * The projection state is intentionally constant: prices are not log-derived,
 * they are configuration. Registering one unit keeps the value on the same
 * wire and change feed as every other projection, and the Client treats the
 * value as optional so the line still renders (with built-in defaults) while
 * this half is absent.
 */

/** Price of one model, in `currency` per one million tokens. */
const DEFAULT_MODELS = {
  'deepseek-flash': { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 },
  'deepseek-v4-flash': { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 },
  'deepseek-v4-flash-vision-exp': { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 },
  'deepseek-v4-pro': { input: 4.5, cacheRead: 0.15, cacheWrite: 4.5, output: 13.5 },
}

/** Configuration defaults, mirrored by the Client fallback table. */
const DEFAULTS = {
  /** Currency symbol printed before the amount. */
  currency: '¥',
  /** Apply the peak/off-peak rule to the price table. */
  peakPricing: true,
  /** Peak-hour price multiplier over the base (off-peak) price. */
  peakMultiplier: 2,
  /** Peak windows in Beijing time, `[startHour, endHour)`; minutes are ignored. */
  peakHours: [[9, 12], [14, 18]],
  /** `YYYY-MM-DD` Beijing dates billed at the off-peak price (holidays). */
  offPeakDates: [],
  /** Model whose price applies when a Turn carries no route attribution. */
  defaultModel: 'deepseek-flash',
  models: DEFAULT_MODELS,
}

/** A schema stub: projection values are produced by this plugin, so parsing only copies. */
const passThroughSchema = Object.freeze({ parse: (value) => value })

function toPrice(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return undefined
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : undefined
}

function normalizeModel(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const input = toPrice(raw.input)
  const cacheRead = toPrice(raw.cacheRead)
  const cacheWrite = toPrice(raw.cacheWrite)
  const output = toPrice(raw.output)
  if (input === undefined || cacheRead === undefined || output === undefined) return undefined
  return { input, cacheRead, cacheWrite: cacheWrite === undefined ? input : cacheWrite, output }
}

function normalizeHours(raw) {
  if (!Array.isArray(raw)) return DEFAULTS.peakHours
  const hours = []
  for (const window of raw) {
    if (!Array.isArray(window) || window.length < 2) continue
    const start = Number(window[0])
    const end = Number(window[1])
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 24 || start >= end) continue
    hours.push([start, end])
  }
  return hours.length > 0 ? hours : DEFAULTS.peakHours
}

/**
 * Merge the row config over the defaults.
 * @param config - the Loader row's `config` object, or undefined.
 * @returns the JSON view published to the browser.
 */
function normalizeConfig(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const merged = { ...DEFAULT_MODELS }
  if (source.models !== null && typeof source.models === 'object') {
    for (const [key, value] of Object.entries(source.models)) {
      const model = normalizeModel(value)
      if (model !== undefined) merged[key] = model
    }
  }
  const multiplier = toPrice(source.peakMultiplier)
  const currency = typeof source.currency === 'string' && source.currency.length > 0
    ? source.currency
    : DEFAULTS.currency
  const defaultModel = typeof source.defaultModel === 'string' && source.defaultModel.length > 0
    ? source.defaultModel
    : DEFAULTS.defaultModel
  const offPeakDates = Array.isArray(source.offPeakDates)
    ? source.offPeakDates.filter((date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))
    : DEFAULTS.offPeakDates
  return {
    version: 1,
    currency,
    peakPricing: source.peakPricing === undefined ? DEFAULTS.peakPricing : source.peakPricing !== false,
    peakMultiplier: multiplier === undefined || multiplier < 1 ? DEFAULTS.peakMultiplier : multiplier,
    peakHours: normalizeHours(source.peakHours),
    offPeakDates,
    defaultModel,
    models: merged,
  }
}

export const name = 'dsh-turn-cost'

/** The projection registry must exist before this plugin publishes its price view. */
export const inject = ['sessionProjections']

/**
 * Publish the price configuration as a Session projection.
 * @param ctx - Host plugin context.
 * @param config - the row's `config` object.
 */
export async function apply(ctx, config) {
  const view = Object.freeze(normalizeConfig(config))
  const state = Object.freeze({ published: true })
  await ctx.sessionProjections.register({
    key: 'turnCost',
    stateVersion: 1,
    stateSchema: passThroughSchema,
    init: () => state,
    // Prices are configuration, not a log fold: every event keeps the same
    // reference, so the drive does no downstream work.
    apply: (current) => current,
    wire: {
      viewSchema: passThroughSchema,
      view: () => view,
      // The value repeats in every Session list row for no benefit; the opened
      // Session's full snapshot still carries it.
      summary: false,
    },
  })
}
