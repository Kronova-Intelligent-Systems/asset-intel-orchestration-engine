-- Allows asset_type = 'financial' for traditional-finance holdings (cash, equities, bonds, funds).
-- Digital assets keep using 'digital'; asset_class carries the finer finance-oriented class.
--
-- Only widens the existing check: every value that was valid before is still valid.
-- Safe to re-run.

ALTER TABLE public.assets DROP CONSTRAINT IF EXISTS assets_asset_type_check;

ALTER TABLE public.assets
  ADD CONSTRAINT assets_asset_type_check CHECK (
    asset_type = ANY (ARRAY[
      'equipment', 'vehicle', 'container', 'device', 'infrastructure',
      'inventory', 'technology', 'building', 'digital', 'financial'
    ])
  );
