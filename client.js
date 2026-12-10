/**
 * dsh-turn-cost — Client half.
 *
 * Registers one `conversation.chat.turnTail` entry: a compact line above the
 * completed reply's action row that shows what the reply cost, priced from the
 * exact provider-reported usage the Turn footer already carries. The price
 * table normally arrives through the Host's `turnCost` session projection;
 * when that projection is absent the built-in defaults below still render.
 *
 * A model without a configured price is never guessed: the line shows the
 * token count and an em dash instead of an amount, so a wrong route cannot
 * masquerade as an exact figure.
 */
window.__ModuleLoader__.load({
  id: 'dsh-turn-cost',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'turnCost'

    // Mirrors the Host defaults: used only when the `turnCost` projection is
    // absent, so the line still works while the Host half is inactive.
    const DEFAULT_MODELS = {
      'deepseek-flash': { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 },
      'deepseek-v4-flash': { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 },
      'deepseek-v4-flash-vision-exp': { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 },
      'deepseek-v4-pro': { input: 4.5, cacheRead: 0.15, cacheWrite: 4.5, output: 13.5 },
    }
    const DEFAULT_CONFIG = {
      currency: '¥',
      peakPricing: true,
      peakMultiplier: 2,
      peakHours: [[9, 12], [14, 18]],
      offPeakDates: [],
      defaultModel: 'deepseek-flash',
      models: DEFAULT_MODELS,
    }

    const zh = {
      'line.label': '本轮消耗',
      'icon.peak': '高峰时段',
      'icon.valley': '空闲时段',
      'tip.model': '模型：{model}',
      'tip.peak': '按本轮结束时间：高峰时段，单价 ×{mult}',
      'tip.valley': '按本轮结束时间：空闲时段单价',
      'tip.input': '输入未命中缓存 {tokens} tok × {price}/M tok = {amount}',
      'tip.cacheRead': '缓存命中 {tokens} tok × {price}/M tok = {amount}',
      'tip.cacheWrite': '缓存写入 {tokens} tok × {price}/M tok = {amount}',
      'tip.output': '输出 {tokens} tok × {price}/M tok = {amount}',
      'tip.mixed': '本轮涉及多个模型，用量桶无法按模型拆分，按 {model} 统一计价',
      'tip.unpriced': '模型 {model} 没有配置单价，未估算金额',
      'tip.total': '合计 {amount} · {tokens} tok',
      'tip.note': '按本轮真实 token 用量与配置单价估算，不是账单',
    }
    const en = {
      'line.label': 'This turn',
      'icon.peak': 'Peak hours',
      'icon.valley': 'Off-peak hours',
      'tip.model': 'Model: {model}',
      'tip.peak': 'By this Turn’s end time: peak hours, unit price ×{mult}',
      'tip.valley': 'By this Turn’s end time: off-peak unit price',
      'tip.input': 'Input, cache miss {tokens} tok × {price}/M tok = {amount}',
      'tip.cacheRead': 'Cache hit {tokens} tok × {price}/M tok = {amount}',
      'tip.cacheWrite': 'Cache write {tokens} tok × {price}/M tok = {amount}',
      'tip.output': 'Output {tokens} tok × {price}/M tok = {amount}',
      'tip.mixed': 'Several models served this Turn; usage buckets cannot be split per model, priced as {model}',
      'tip.unpriced': 'No unit price is configured for {model}, so no amount was estimated',
      'tip.total': 'Total {amount} · {tokens} tok',
      'tip.note': 'Estimated from this Turn’s reported token usage and the configured unit prices; not a bill',
    }

    function fallbackTranslate(key, params) {
      const template = en[key] !== undefined ? en[key] : (zh[key] !== undefined ? zh[key] : key)
      return params === undefined ? template : template.replace(/\{(\w+)\}/g, (match, name) =>
        (params[name] === undefined ? match : String(params[name])))
    }

    function group(value) {
      const text = String(Math.round(value))
      return text.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    function amount(value, currency) {
      if (!Number.isFinite(value) || value <= 0) return `${currency}0.00`
      const digits = value >= 1 ? 2 : value >= 0.01 ? 3 : value >= 0.0001 ? 4 : 6
      return `${currency}${value.toFixed(digits)}`
    }

    function unitPrice(value, currency) {
      if (!Number.isFinite(value)) return `${currency}0`
      return `${currency}${Number(value.toFixed(4))}`
    }

    function mergeConfig(view) {
      const source = view !== null && typeof view === 'object' ? view : {}
      return {
        currency: typeof source.currency === 'string' && source.currency !== '' ? source.currency : DEFAULT_CONFIG.currency,
        peakPricing: source.peakPricing === undefined ? DEFAULT_CONFIG.peakPricing : source.peakPricing !== false,
        peakMultiplier: Number(source.peakMultiplier) >= 1 ? Number(source.peakMultiplier) : DEFAULT_CONFIG.peakMultiplier,
        peakHours: Array.isArray(source.peakHours) && source.peakHours.length > 0 ? source.peakHours : DEFAULT_CONFIG.peakHours,
        offPeakDates: Array.isArray(source.offPeakDates) ? source.offPeakDates : DEFAULT_CONFIG.offPeakDates,
        defaultModel: typeof source.defaultModel === 'string' && source.defaultModel !== '' ? source.defaultModel : DEFAULT_CONFIG.defaultModel,
        models: source.models !== null && typeof source.models === 'object'
          ? { ...DEFAULT_MODELS, ...source.models }
          : DEFAULT_MODELS,
      }
    }

    /** Beijing (UTC+8) peak-hour test; weekends and configured holiday dates are off-peak. */
    function isPeak(timeMs, cfg) {
      if (!cfg.peakPricing) return false
      const time = Number(timeMs)
      if (!Number.isFinite(time)) return false
      const beijing = new Date(time + 8 * 3600 * 1000)
      if (cfg.offPeakDates.includes(beijing.toISOString().slice(0, 10))) return false
      const weekday = beijing.getUTCDay()
      if (weekday === 0 || weekday === 6) return false
      const hour = beijing.getUTCHours()
      for (const window of cfg.peakHours) {
        if (!Array.isArray(window)) continue
        const start = Number(window[0])
        const end = Number(window[1])
        if (hour >= start && hour < end) return true
      }
      return false
    }

    /** Exact key, then the longest configured key contained in the model id. */
    function priceFor(models, model) {
      const wanted = String(model === undefined || model === null ? '' : model).toLowerCase()
      if (wanted === '') return undefined
      if (models[wanted] !== undefined) return models[wanted]
      let best
      for (const key of Object.keys(models)) {
        const lower = key.toLowerCase()
        if (lower === '' || !wanted.includes(lower)) continue
        if (best === undefined || lower.length > best.length) best = lower
      }
      return best === undefined ? undefined : models[best]
    }

    function turnTailData(turn) {
      try {
        if (turn === null || typeof turn !== 'object' || turn.data === undefined) return undefined
        return turn.data.get('turn-tail')
      } catch {
        return undefined
      }
    }

    function readTime(data) {
      const time = data !== null && typeof data === 'object' ? Number(data.time) : NaN
      return Number.isFinite(time) ? time : Date.now()
    }

    /** Sun glyph: DeepSeek's peak-hours price window. */
    function sunIcon(label) {
      const rays = ['M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2',
        'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M19.1 4.9l-1.4 1.4', 'M6.3 17.7l-1.4 1.4']
      return h('svg', {
        key: 'period-icon', width: 15, height: 15, viewBox: '0 0 24 24', role: 'img', 'aria-label': label,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', style: { flex: 'none' },
      }, h('circle', { key: 'sun', cx: 12, cy: 12, r: 4.2 }), rays.map((d, index) => h('path', { key: index, d })))
    }

    /** Crescent glyph: off-peak (valley) price hours. */
    function moonIcon(label) {
      return h('svg', {
        key: 'period-icon', width: 15, height: 15, viewBox: '0 0 24 24', role: 'img', 'aria-label': label,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', style: { flex: 'none' },
      }, h('path', { key: 'moon', d: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z' }))
    }

    /**
     * Standalone cost line above the action row. It is a sibling of that row,
     * so the row's hover-reveal opacity never hides it, and it keeps the
     * transcript's left alignment instead of following the icon row.
     */
    function lineStyle() {
      return {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        minHeight: '20px',
        fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) + 1px)',
        lineHeight: 'calc(20px + var(--dsh-content-font-delta, 0px))',
        color: 'var(--dsw-alias-label-tertiary)',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        userSelect: 'text',
        cursor: 'help',
      }
    }

    function TurnCostLine({ turn, t, useProjection }) {
      const projected = typeof useProjection === 'function' ? useProjection('turnCost') : undefined
      const cfg = mergeConfig(projected)
      const data = turnTailData(turn)
      const usage = data !== undefined && data !== null ? data.tokenUsage : undefined
      if (usage === undefined || usage === null) return null
      const totalTokens = Number(usage.totalTokens)
      if (!Number.isFinite(totalTokens) || totalTokens <= 0) return null

      const tr = typeof t === 'function' ? t : fallbackTranslate
      const routes = Array.isArray(usage.routes) ? usage.routes : []
      const models = routes
        .map((route) => (route === null || typeof route !== 'object' ? '' : String(route.model || '')))
        .filter((model) => model !== '')
      const unique = [...new Set(models)]
      const attributed = unique.length > 0
      const model = attributed ? unique[0] : cfg.defaultModel
      const price = attributed
        ? priceFor(cfg.models, model)
        : (priceFor(cfg.models, cfg.defaultModel) ?? DEFAULT_MODELS['deepseek-flash'])
      const priced = price !== undefined
      const mixed = unique.length > 1
      const peakTime = isPeak(readTime(data), cfg)
      const peak = priced && peakTime
      const multiplier = peak ? cfg.peakMultiplier : 1

      const input = Number(usage.uncachedInputTokens) || 0
      const cacheRead = Number(usage.cacheReadTokens) || 0
      const cacheWrite = Number(usage.cacheWriteTokens) || 0
      const output = Number(usage.outputTokens) || 0

      const cacheWritePrice = priced ? (price.cacheWrite === undefined ? price.input : price.cacheWrite) : 0
      const inputCost = priced ? (input * price.input) / 1e6 : 0
      const cacheReadCost = priced ? (cacheRead * price.cacheRead) / 1e6 : 0
      const cacheWriteCost = priced ? (cacheWrite * cacheWritePrice) / 1e6 : 0
      const outputCost = priced ? (output * price.output) / 1e6 : 0
      const total = (inputCost + cacheReadCost + cacheWriteCost + outputCost) * multiplier

      const details = [tr('tip.model', { model })]
      if (!priced) {
        details.push(tr('tip.unpriced', { model }))
      } else {
        if (peak && multiplier > 1) details.push(tr('tip.peak', { mult: multiplier }))
        else details.push(tr('tip.valley'))
        if (mixed) details.push(tr('tip.mixed', { model }))
        if (input > 0) details.push(tr('tip.input', {
          tokens: group(input),
          price: unitPrice(price.input, cfg.currency),
          amount: amount(inputCost * multiplier, cfg.currency),
        }))
        if (cacheRead > 0) details.push(tr('tip.cacheRead', {
          tokens: group(cacheRead),
          price: unitPrice(price.cacheRead, cfg.currency),
          amount: amount(cacheReadCost * multiplier, cfg.currency),
        }))
        if (cacheWrite > 0) details.push(tr('tip.cacheWrite', {
          tokens: group(cacheWrite),
          price: unitPrice(cacheWritePrice, cfg.currency),
          amount: amount(cacheWriteCost * multiplier, cfg.currency),
        }))
        if (output > 0) details.push(tr('tip.output', {
          tokens: group(output),
          price: unitPrice(price.output, cfg.currency),
          amount: amount(outputCost * multiplier, cfg.currency),
        }))
        details.push(tr('tip.total', { amount: amount(total, cfg.currency), tokens: group(totalTokens) }))
      }
      details.push(tr('tip.note'))

      const label = 'line.label'
      const shownAmount = priced ? `${mixed ? '≈' : ''}${amount(total, cfg.currency)}` : `${cfg.currency}—`
      const icon = cfg.peakPricing
        ? (peakTime ? sunIcon(tr('icon.peak')) : moonIcon(tr('icon.valley')))
        : null

      return h('div', {
        'data-turn-cost': model,
        'data-turn-cost-state': priced ? 'priced' : 'unpriced',
        'data-turn-cost-peak': peakTime ? 'peak' : 'off-peak',
        role: 'note',
        'aria-label': details.join('; '),
        style: lineStyle(),
        title: details.join('\n'),
      },
      icon,
      h('span', { key: 'label' }, tr(label)),
      h('span', {
        key: 'amount',
        style: { color: 'var(--dsw-alias-label-secondary)', fontWeight: 600 },
      }, shownAmount))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'turn-cost: dictionaries')
        ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
          name: 'conversation.chat.turnTail',
          id: 'dsh-turn-cost',
          order: 90,
          locale: NS,
        }, TurnCostLine))
      },
    }
  },
})
