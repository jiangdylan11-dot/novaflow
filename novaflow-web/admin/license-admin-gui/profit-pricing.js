// Profit maths shared by the admin page (browser) and admin-data.js (Node).
// Everything here is a pure calculation: nothing reads or writes the database.
//
// One number drives every price: the profit rate the operator wants,
//   profit rate = (income − cost) ÷ income.
// A credit sells for `priceUsd`, a call costs `costUsd`, so the charge that
// reaches that rate is  costUsd ÷ (priceUsd × (1 − rate))  credits. The server
// charges  costUsd × credits_per_usd × markup , so markup is derived from it.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FoartProfitPricing = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MAX_RATE = 0.9;
  const EXCLUDED_FEATURES = new Set(["admin_adjust", "quota_migration", "local"]);

  function positive(value) {
    if (value == null || typeof value === "boolean" || typeof value === "object" || String(value).trim() === "") return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  // USD a user pays for one credit. The USD figure wins; otherwise CNY ÷ rate.
  function creditPriceUsd(settings) {
    const usd = positive(settings?.credit_price_usd);
    if (usd != null) return usd;
    const cny = positive(settings?.credit_price_cny), exchange = positive(settings?.usd_cny);
    return cny != null && exchange != null ? cny / exchange : null;
  }

  function rateFromMarkup(markup, creditsPerUsd, priceUsd) {
    const sold = positive(markup) * positive(creditsPerUsd) * positive(priceUsd);
    return Number.isFinite(sold) && sold > 0 ? 1 - 1 / sold : null;
  }

  function markupForRate(rate, creditsPerUsd, priceUsd) {
    const r = Number(rate), perUsd = positive(creditsPerUsd), price = positive(priceUsd);
    if (!Number.isFinite(r) || r < 0 || r > MAX_RATE || perUsd == null || price == null) return null;
    return Math.round(1e6 / (perUsd * price * (1 - r))) / 1e6;
  }

  const ceilCredits = (value) => Math.ceil(value - 1e-9);
  const itemRate = (credits, costUsd, priceUsd) => credits > 0 && priceUsd > 0 ? 1 - costUsd / (credits * priceUsd) : null;

  // Every price that follows the profit rate, as it is now and as it would be.
  // `config` is the normalized feature_credit_config.
  function planPricing(config, { rate, priceUsd } = {}) {
    const perUsd = positive(config?.credits_per_usd);
    const price = positive(priceUsd);
    const token = config?.token_billing || {};
    const online = config?.xiaotao_online || {};
    const tokenMarkupNow = positive(token.markup);
    const onlineMarkupNow = positive(online.markup);
    const markup = markupForRate(rate, perUsd, price);
    if (markup == null || tokenMarkupNow == null || onlineMarkupNow == null) return null;
    const costs = config?.rh_cost_usd || {};
    const fixed = [];
    for (const [key, raw] of Object.entries(config?.prices || {})) {
      if (key === "local") continue;
      const now = Number(raw), cost = Number(costs[key]);
      if (!Number.isFinite(now)) continue;
      // No recorded cost: there is nothing to derive a price from, keep it.
      const known = Number.isFinite(cost) && cost > 0;
      const next = known ? Math.max(1, ceilCredits(cost * perUsd * markup)) : now;
      fixed.push({ key, costUsd: known ? cost : null, now, next,
        rateNow: known ? itemRate(now, cost, price) : null, rateNext: known ? itemRate(next, cost, price) : null });
    }
    const tokenRatio = markup / tokenMarkupNow;
    const capNow = Number(token.settle_cap_credits);
    const capNext = Math.max(1, ceilCredits(capNow * tokenRatio));
    const estimates = [];
    for (const [resolution, row] of Object.entries(token.estimate_credits || {})) {
      for (const [quality, raw] of Object.entries(row || {})) {
        const now = Number(raw);
        if (!Number.isFinite(now)) continue;
        estimates.push({ resolution, quality, now, next: now > 0 ? Math.min(capNext, Math.max(1, ceilCredits(now * tokenRatio))) : 0 });
      }
    }
    const plan = {
      rate: Number(rate), priceUsd: price, creditsPerUsd: perUsd, markup, fixed,
      token: { markupNow: tokenMarkupNow, markupNext: markup, rateNow: rateFromMarkup(tokenMarkupNow, perUsd, price),
        capNow, capNext, estimates },
      online: { markupNow: onlineMarkupNow, markupNext: markup, rateNow: rateFromMarkup(onlineMarkupNow, perUsd, price),
        // Credits charged for one USD of model cost.
        perUsdNow: perUsd * onlineMarkupNow, perUsdNext: perUsd * markup }
    };
    plan.changes = fixed.filter((item) => item.next !== item.now).length
      + estimates.filter((item) => item.next !== item.now).length
      + (capNext !== capNow ? 1 : 0)
      + (Math.abs(markup - tokenMarkupNow) > 1e-9 ? 1 : 0)
      + (Math.abs(markup - onlineMarkupNow) > 1e-9 ? 1 : 0);
    return plan;
  }

  // The payload for saveFeatureCreditAdmin that makes the plan real.
  function planToConfigPatch(plan) {
    const prices = {}, estimate = {};
    for (const item of plan.fixed) prices[item.key] = item.next;
    for (const item of plan.token.estimates) {
      estimate[item.resolution] = estimate[item.resolution] || {};
      estimate[item.resolution][item.quality] = item.next;
    }
    return {
      prices,
      token_billing: { markup: plan.token.markupNext, settle_cap_credits: plan.token.capNext, estimate_credits: estimate },
      // The per-message hold limit is left alone: the database owns it.
      xiaotao_online: { markup: plan.online.markupNext }
    };
  }

  function ledgerProfitRow(row, priceUsd) {
    const numeric = (value) => value == null || typeof value === "boolean" || typeof value === "object" || String(value).trim() === "" ? NaN : Number(value);
    const feature = String(row?.feature || "").toLowerCase();
    if (row?.status !== "settled" || !feature || EXCLUDED_FEATURES.has(feature) || /^local[_-]/.test(feature)) return { counted: false };
    const credits = numeric(row.settled_credits), cost = numeric(row.rh_cost_usd);
    if (!(Number.isFinite(credits) && credits > 0)) return { counted: false };
    const currency = String(row.rh_cost_currency || "USD").toUpperCase();
    if (!(Number.isFinite(cost) && cost >= 0) || currency !== "USD") return { counted: false, missingCost: true };
    const price = positive(priceUsd);
    const income = price == null ? null : credits * price;
    return { counted: true, credits, cost, income, profit: income == null ? null : income - cost };
  }

  const pad = (n) => String(n).padStart(2, "0");

  // Month and day totals from settled ledger rows, in the machine's local time.
  function summarizeLedgerProfit(rows, priceUsd, now = new Date()) {
    const months = new Map(), days = new Map();
    let missingCost = 0, counted = 0, first = null, last = null;
    const add = (map, key, item) => {
      const bucket = map.get(key) || { key, income: 0, cost: 0, profit: 0, credits: 0, count: 0 };
      bucket.income += item.income || 0;
      bucket.cost += item.cost;
      bucket.profit += item.profit || 0;
      bucket.credits += item.credits;
      bucket.count += 1;
      map.set(key, bucket);
    };
    for (const row of Array.isArray(rows) ? rows : []) {
      const item = ledgerProfitRow(row, priceUsd);
      if (item.missingCost) missingCost += 1;
      if (!item.counted) continue;
      const at = new Date(row.settled_at || row.created_at);
      if (!Number.isFinite(at.getTime())) continue;
      const month = `${at.getFullYear()}-${pad(at.getMonth() + 1)}`;
      add(months, month, item);
      add(days, `${month}-${pad(at.getDate())}`, item);
      counted += 1;
      if (!first || at < first) first = at;
      if (!last || at > last) last = at;
    }
    const sorted = (map) => [...map.values()].sort((a, b) => a.key < b.key ? -1 : 1)
      .map((b) => ({ ...b, rate: b.income > 0 ? b.profit / b.income : null }));
    const monthList = sorted(months), dayList = sorted(days);
    const extreme = (list, sign) => list.reduce((best, item) => !best || sign * (item.profit - best.profit) > 0 ? item : best, null);
    const thisMonthKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const total = monthList.reduce((sum, m) => ({ income: sum.income + m.income, cost: sum.cost + m.cost, profit: sum.profit + m.profit }), { income: 0, cost: 0, profit: 0 });
    return {
      hasPrice: positive(priceUsd) != null,
      priceUsd: positive(priceUsd),
      counted, missingCost,
      firstAt: first ? first.toISOString() : null,
      lastAt: last ? last.toISOString() : null,
      thisMonthKey,
      thisMonth: months.has(thisMonthKey) ? monthList.find((m) => m.key === thisMonthKey) : { key: thisMonthKey, income: 0, cost: 0, profit: 0, credits: 0, count: 0, rate: null },
      months: monthList,
      days: dayList,
      bestMonth: extreme(monthList, 1), worstMonth: extreme(monthList, -1),
      bestDay: extreme(dayList, 1), worstDay: extreme(dayList, -1),
      total: { ...total, rate: total.income > 0 ? total.profit / total.income : null }
    };
  }

  return { MAX_RATE, creditPriceUsd, rateFromMarkup, markupForRate, planPricing, planToConfigPatch, ledgerProfitRow, summarizeLedgerProfit };
});
