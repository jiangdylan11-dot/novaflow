-- Nano Banana 3 beside Nano Banana 2.1 (Dylan, 2026-12-14): 26 credits a picture.
-- RunningHub serves it at /openapi/v2/google/nano-banana-3/{text-to-image,edit}, billed by
-- tokens at Google's price ($30 / M image-output tokens: about $0.034 1K, $0.05 2K, $0.113 4K).
-- Foart charges a fixed per-image price from the 2K cost plus thinking and reference tokens
-- ($0.06 x 211 credits/USD x 2 = 26).
--
-- Same shape as 20261110090000_cloud_image_line_prices.sql: (1) feature_credit_quote knows
-- nano_banana_3 as a built-in default and counts it per image, so a stored config without it
-- still prices it instead of refusing the hold; (2) the price and catalog cost are written into
-- the stored config where missing, so the admin price page shows and can change them.
-- reserve/settle/finalize/status functions are untouched.

create or replace function public.feature_credit_quote(p_feature text, p_units integer)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare
  v_key text := public.canonical_credit_feature(p_feature);
  v_config jsonb := coalesce((select value from public.system_settings where key = 'feature_credit_config'), '{}'::jsonb);
  v_defaults jsonb := jsonb_build_object(
    'xiaotao_vision', 4, 'online_chat_turn', 4, 'prompt_optimize', 4, 'image_reverse', 4,
    'lean_research', 14, 'gpt_image_2_5_economy', 20, 'gpt_image_2_official', 4,
    'gpt_image_2_edit', 11, 'nano_banana_21', 13, 'nano_banana_3', 26, 'grok_image_official', 8,
    'grok_image_g42', 6, 'local', 0
  );
  v_cost_defaults jsonb := jsonb_build_object(
    'xiaotao_vision', 0.0073, 'online_chat_turn', 0.0034, 'prompt_optimize', 0.0075,
    'image_reverse', 0.0073, 'lean_research', 0.0306, 'gpt_image_2_5_economy', 0.05,
    'gpt_image_2_official', 0.009, 'gpt_image_2_edit', 0.027, 'nano_banana_21', 0.03,
    'nano_banana_3', 0.06,
    'grok_image_official', 0.02, 'grok_image_g42', 0.01, 'local', 0
  );
  v_prices jsonb;
  v_costs jsonb;
  v_per_image boolean;
  v_units integer;
  v_price numeric;
  v_cost numeric;
begin
  if v_key = '' then
    raise exception using errcode = '22023', message = 'feature_credit_quote: invalid feature';
  end if;
  if v_key = 'local' then
    return jsonb_build_object('feature', 'local', 'units', 1, 'unit_price', 0, 'credits', 0, 'rh_cost_usd', 0, 'local', true);
  end if;
  v_prices := v_defaults || coalesce(v_config->'prices', '{}'::jsonb);
  v_prices := v_prices || jsonb_build_object('local', 0);
  v_costs := v_cost_defaults || coalesce(v_config->'rh_cost_usd', '{}'::jsonb);
  v_per_image := v_key in ('gpt_image_2_5_economy', 'gpt_image_2_official', 'gpt_image_2_edit', 'nano_banana_21', 'nano_banana_3', 'grok_image_official', 'grok_image_g42', 'gpt_image_2_5_token');
  v_units := case when v_per_image then least(greatest(coalesce(p_units, 1), 1), 100) else 1 end;
  if v_prices ? v_key and v_prices->>v_key is not null and v_prices->>v_key <> 'null' then
    v_price := round((v_prices->>v_key)::numeric);
  else
    v_price := null;
  end if;
  if v_price is null or v_price < 0 then
    return jsonb_build_object('feature', v_key, 'units', v_units, 'unpriced', true, 'local', false);
  end if;
  v_cost := coalesce((v_costs->>v_key)::numeric, 0) * v_units;
  return jsonb_build_object(
    'feature', v_key, 'units', v_units, 'unit_price', v_price,
    'credits', v_price * v_units, 'rh_cost_usd', v_cost,
    'local', v_price = 0, 'unpriced', false, 'per_image', v_per_image
  );
end;
$$;

revoke all on function public.feature_credit_quote(text, integer) from public, anon, authenticated;
grant execute on function public.feature_credit_quote(text, integer) to service_role;

-- Store the price where the config lacks it. An admin's own number is kept.
do $$
declare
  v_value jsonb;
  v_prices jsonb;
  v_costs jsonb;
begin
  select value into v_value from public.system_settings where key = 'feature_credit_config' for update;
  if v_value is null or jsonb_typeof(v_value) <> 'object' then
    return;
  end if;
  v_prices := jsonb_build_object('nano_banana_3', 26)
    || coalesce(case when jsonb_typeof(v_value->'prices') = 'object' then v_value->'prices' end, '{}'::jsonb);
  v_costs := jsonb_build_object('nano_banana_3', 0.06)
    || coalesce(case when jsonb_typeof(v_value->'rh_cost_usd') = 'object' then v_value->'rh_cost_usd' end, '{}'::jsonb);
  update public.system_settings
     set value = v_value || jsonb_build_object('prices', v_prices, 'rh_cost_usd', v_costs),
         updated_at = clock_timestamp()
   where key = 'feature_credit_config';
end;
$$;

notify pgrst, 'reload schema';
