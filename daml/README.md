# daml/

`AssetTokenization.daml` is a pure simulation, an illustrative sample. It is not the production contract and is not representative of the contracts live on the Canton Network today, which are published as `aethernet-core`.

- Kronova's live Daml contracts, including `aethernet-core`, are maintained in private repositories.
- This repository does not build, upload or verify this file. There is no `daml.yaml` or `multi-package.yaml`.
- The app (`app/actions/quick-tokenization-actions.ts`, `lib/blockchain/canton-client.ts`) calls `AssetTokenization:TokenizedAsset` and `AssetTokenization:OAuthAssetAccess` through the Canton JSON Ledger API. It expects a package with those templates to be deployed already to a ledger you operate.
- Configuration: `CANTON_LEDGER_API_URL` and `CANTON_ACCESS_TOKEN`.
- The sample targets Daml SDK 3.4.11. It imports `DA.Finance.Types`, which comes from the Daml Finance libraries and must be added as a dependency in your own project.

## No ledger configured

If Canton authentication or contract creation fails, tokenization still writes its Supabase rows, but they are marked as simulated:

- `blockchain_network` is `simulated`
- `smart_contract_address` starts with `simulated_`
- `transaction_hash` is null
- `metadata.simulated` is `true`

Treat any record with those markers as having no on-chain counterpart.

## Not verified

The action's payload (string amounts, nested `metadata` object, `Kronova::<user id>` party names, no package ID) has not been checked against a live ledger and may need changes to match your deployed templates.
