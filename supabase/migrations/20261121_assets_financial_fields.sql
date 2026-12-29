-- Adds the fields digital assets and traditional-finance holdings need to the assets table.
--
-- Additive and safe to re-run: every column is nullable (or defaulted), nothing existing is
-- modified, and no existing rows are rewritten except to receive the defaults below.
--
--   currency        ISO 4217 code ('USD') or a ticker for on-chain units ('SUI'). Values such as
--                   current_value and purchase_cost are denominated in this currency.
--   asset_class     Finance-oriented class (cash, equity, fixed_income, fund, real_estate,
--                   commodity, cryptocurrency, stablecoin, tokenized_rwa, nft, ...). asset_type
--                   stays the coarse operational type ('digital', 'financial', 'equipment', ...).
--   quantity        Units held (shares, coins, face-value units). current_value is the total
--                   position value, not a per-unit price.
--   identifiers     Market and on-chain identifiers: isin, cusip, figi, ticker, exchange, chain,
--                   contract_address, token_standard, token_id, wallet_address, ...
--   financial_data  Valuation, income and custody terms: valuation basis, coupon, maturity,
--                   yield, custodian, settlement, KYC/jurisdiction, and the Plaid link for
--                   bank, brokerage and credit accounts.

ALTER TABLE public.assets
  ADD COLUMN IF NOT EXISTS currency text DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS asset_class text,
  ADD COLUMN IF NOT EXISTS quantity numeric,
  ADD COLUMN IF NOT EXISTS identifiers jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS financial_data jsonb DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.assets.currency IS 'ISO 4217 code or on-chain ticker that value fields are denominated in';
COMMENT ON COLUMN public.assets.asset_class IS 'Finance-oriented asset class, e.g. equity, fixed_income, cryptocurrency, stablecoin, tokenized_rwa';
COMMENT ON COLUMN public.assets.quantity IS 'Units held; current_value is the total position value';
COMMENT ON COLUMN public.assets.identifiers IS 'Market and on-chain identifiers: isin, cusip, figi, ticker, chain, contract_address, token_id, wallet_address';
COMMENT ON COLUMN public.assets.financial_data IS 'Valuation basis, income terms, custody, settlement and Plaid link data';

CREATE INDEX IF NOT EXISTS assets_user_asset_class_idx ON public.assets (user_id, asset_class);

-- Make PostgREST pick up the new columns without waiting for a schema cache refresh.
NOTIFY pgrst, 'reload schema';
