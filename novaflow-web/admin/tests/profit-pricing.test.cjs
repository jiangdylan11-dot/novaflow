const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const pricing = require("../license-admin-gui/profit-pricing.js");

const PRICE = 1 / 35 / 6.7;
const config = () => ({
  credits_per_usd: 211,
  prices: { local: 0, prompt_optimize: 4, gpt_image_2_5_economy: 20, grok_image_g42: 6, future_feature: 9 },
  rh_cost_usd: { local: 0, prompt_optimize: 0.0075, gpt_image_2_5_economy: 0.05, grok_image_g42: 0.01 },
  token_billing: { markup: 2, settle_cap_credits: 40, estimate_credits: { "1k": { low: 3, medium: 6 }, "2k": { high: 40 } } },
  xiaotao_online: { markup: 1.5, message_cap_credits: 80 }
});

test("the profit rate and the markup are two views of the same number", () => {
  const rate = pricing.rateFromMarkup(2, 211, PRICE);
  assert.ok(Math.abs(rate - 0.4443) < 0.0001);
  assert.ok(Math.abs(pricing.markupForRate(rate, 211, PRICE) - 2) < 1e-5);
  assert.ok(Math.abs(pricing.markupForRate(0.5, 211, PRICE) * 211 * PRICE - 2) < 1e-5, "50% means charging twice the cost");
  for (const bad of [-0.1, 0.91, NaN, "x"]) assert.equal(pricing.markupForRate(bad, 211, PRICE), null);
  assert.equal(pricing.markupForRate(0.5, 211, null), null);
});

test("one profit rate re-prices every online feature and never lands below it", () => {
  const plan = pricing.planPricing(config(), { rate: 0.5, priceUsd: PRICE });
  const fixed = Object.fromEntries(plan.fixed.map((item) => [item.key, item]));
  assert.equal(fixed.gpt_image_2_5_economy.next, 24);
  assert.equal(fixed.prompt_optimize.next, 4);
  assert.equal(fixed.grok_image_g42.next, 5, "a price above the wanted rate comes down");
  for (const item of plan.fixed) if (item.costUsd != null) assert.ok(item.rateNext >= 0.5 - 1e-9, item.key);
  assert.deepEqual([fixed.future_feature.now, fixed.future_feature.next, fixed.future_feature.costUsd], [9, 9, null], "no known cost, no change");
  assert.equal(plan.fixed.some((item) => item.key === "local"), false);
  assert.equal(plan.token.capNext, 45);
  assert.deepEqual(plan.token.estimates.map((item) => item.next), [4, 7, 45]);
  assert.ok(Math.abs(plan.online.perUsdNext - 469) < 0.01);
  const patch = pricing.planToConfigPatch(plan);
  assert.equal(patch.token_billing.markup, plan.markup);
  assert.deepEqual(patch.xiaotao_online, { markup: plan.markup });
  assert.deepEqual(patch.token_billing.estimate_credits, { "1k": { low: 4, medium: 7 }, "2k": { high: 45 } });
});

test("asking for the rate the prices already have changes nothing", () => {
  const start = config();
  start.xiaotao_online.markup = 2;
  start.prices = { local: 0, gpt_image_2_5_economy: 22 };
  const plan = pricing.planPricing(start, { rate: pricing.rateFromMarkup(2, 211, PRICE), priceUsd: PRICE });
  assert.equal(plan.changes, 0);
});

test("profit totals come only from settled online rows that carry a cost", () => {
  const at = (day, hour = 12) => new Date(2026, 10, day, hour).toISOString();
  const rows = [
    { feature: "online_chat_turn", status: "settled", settled_credits: 100, rh_cost_usd: 0.2, rh_cost_currency: "USD", settled_at: at(3) },
    { feature: "gpt_image_2_edit", status: "settled", settled_credits: 50, rh_cost_usd: 0.3, rh_cost_currency: "USD", created_at: at(5) },
    { feature: "online_chat_turn", status: "settled", settled_credits: 200, rh_cost_usd: 0.1, settled_at: new Date(2026, 9, 30, 12).toISOString() },
    { feature: "xiaotao_vision", status: "settled", settled_credits: 7, rh_cost_usd: null, settled_at: at(3) },
    { feature: "admin_adjust", status: "settled", settled_credits: 9999, rh_cost_usd: 0, settled_at: at(3) },
    { feature: "quota_migration", status: "settled", settled_credits: 9999, rh_cost_usd: 0, settled_at: at(3) },
    { feature: "online_chat_turn", status: "released", settled_credits: 0, rh_cost_usd: 0.5, settled_at: at(3) }
  ];
  const summary = pricing.summarizeLedgerProfit(rows, 0.004, new Date(2026, 10, 20));
  assert.equal(summary.counted, 3);
  assert.equal(summary.missingCost, 1);
  assert.deepEqual(summary.months.map((m) => m.key), ["2026-10", "2026-11"]);
  assert.ok(Math.abs(summary.thisMonth.profit - (150 * 0.004 - 0.5)) < 1e-12);
  assert.ok(Math.abs(summary.thisMonth.rate - (0.1 / 0.6)) < 1e-9);
  assert.equal(summary.bestMonth.key, "2026-10");
  assert.equal(summary.worstMonth.key, "2026-11");
  assert.equal(summary.bestDay.key, "2026-10-30");
  assert.equal(summary.worstDay.key, "2026-11-05");
  assert.ok(summary.worstDay.profit < 0, "a loss stays a loss");
  const unpriced = pricing.summarizeLedgerProfit(rows, null, new Date(2026, 10, 20));
  assert.equal(unpriced.hasPrice, false);
  assert.equal(unpriced.thisMonth.cost, 0.5);
});

function adminData(value) {
  const filename = path.resolve(__dirname, "../license-admin-gui/admin-data.js");
  const realRequire = createRequire(filename);
  const state = { value, ledgerReads: 0 };
  const client = {
    from(table) {
      let action, record, compared, key, offset = 0;
      const q = {
        select() { return q; }, order() { return q; },
        eq(name, v) { if (name === "value") compared = v; if (name === "key") key = v; return q; },
        range(from) { offset = from; return q; },
        update(v) { action = "update"; record = v; return q; },
        async maybeSingle() {
          if (!action) return { data: key === "feature_credit_config" ? { value: structuredClone(state.value) } : key === "feature_credit_profit_estimate" ? { value: { credit_price_usd: 0.004 } } : null };
          if (JSON.stringify(state.value) !== compared) return { data: null };
          state.value = structuredClone(record.value);
          return { data: { key: "feature_credit_config" } };
        },
        then(resolve) {
          assert.equal(table, "credit_ledger");
          state.ledgerReads++;
          resolve({ data: offset ? [] : [{ feature: "online_chat_turn", status: "settled", settled_credits: 100, rh_cost_usd: 0.1, rh_cost_currency: "USD", settled_at: new Date().toISOString() }] });
        }
      };
      return q;
    },
    async rpc() { return { data: null }; }
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    module, exports: module.exports,
    process: { env: { NOVAFLOW_SUPABASE_URL: "https://fixture.invalid", NOVAFLOW_SUPABASE_SERVICE_ROLE_KEY: "fixture-only" }, platform: "linux" },
    console: { log() {}, warn() {} },
    require: name => name === "@supabase/supabase-js" ? { createClient: () => client } : realRequire(name)
  }, { filename });
  return { api: module.exports, state };
}

test("saving a plan writes the chat markup beside its untouched policy fields", async () => {
  const f = adminData({
    prices: { local: 0, prompt_optimize: 4 }, credits_per_usd: 211,
    token_billing: { markup: 2, settle_cap_credits: 40, estimate_credits: { "1k": { low: 3 } } },
    xiaotao_online: { credit_amount_policy: "decimal-v1", credit_precision: 6, credit_rounding: "ceil", minimum_positive_credits: 0 }
  });
  const current = await f.api.getFeatureCreditAdmin();
  const plan = pricing.planPricing(JSON.parse(JSON.stringify(current.config)), { rate: 0.5, priceUsd: PRICE });
  await f.api.saveFeatureCreditAdmin({ config_revision: current.configRevision, ...pricing.planToConfigPatch(plan) });
  assert.deepEqual(f.state.value.xiaotao_online, {
    credit_amount_policy: "decimal-v1", credit_precision: 6, credit_rounding: "ceil", minimum_positive_credits: 0, markup: plan.markup
  });
  assert.equal(f.state.value.token_billing.markup, plan.markup);
  assert.equal(f.state.value.token_billing.settle_cap_credits, 45);
  assert.equal(f.state.value.token_billing.estimate_credits["1k"].low, 4);
  assert.equal(f.state.value.credits_per_usd, 211);
  await assert.rejects(f.api.saveFeatureCreditAdmin({ config_revision: (await f.api.getFeatureCreditAdmin()).configRevision, xiaotao_online: { markup: -1 } }));
});

test("an older nested chat policy is updated where it lives", async () => {
  const f = adminData({ prices: { local: 0 }, credits_per_usd: 211, token_billing: { markup: 2, xiaotao_online: { markup: 1.5, version: "v2" } } });
  const current = await f.api.getFeatureCreditAdmin();
  await f.api.saveFeatureCreditAdmin({ config_revision: current.configRevision, xiaotao_online: { markup: 2.5 } });
  assert.deepEqual(f.state.value.token_billing.xiaotao_online, { markup: 2.5, version: "v2" });
  assert.equal(Object.hasOwn(f.state.value, "xiaotao_online"), false);
});

test("the profit summary reads the settled ledger and prices it with the saved credit price", async () => {
  const f = adminData({});
  const summary = await f.api.getProfitSummary();
  assert.equal(summary.counted, 1);
  assert.ok(Math.abs(summary.thisMonth.profit - 0.3) < 1e-12);
  assert.equal(summary.settings.credit_price_usd, 0.004);
  assert.equal(f.state.ledgerReads, 1);
});
