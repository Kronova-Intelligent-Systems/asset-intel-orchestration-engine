// Sample holdings added by the starter pack. Values are illustrative, not market data, and every
// row is tagged metadata.sample_data so users can tell them apart from real holdings.
//
// Identifiers that exist in the real world (ISIN, CUSIP, contract and coin-type addresses) are only
// used where they are verifiably correct; other instruments deliberately carry none.
//
// The checking and money market accounts follow the plaid_accounts column names under
// financial_data.plaid. When a real Plaid account is imported as an asset, it fills the same shape.

export interface StarterAssetDefinition {
  key: string
  name: string
  description: string
  assetType: "digital" | "financial" | "building" | "equipment"
  category: string
  assetClass: string
  currency: string
  quantity?: number
  purchaseCost?: number
  currentValue: number
  purchaseDate?: string
  depreciationRate?: number
  riskScore?: number
  identifiers: Record<string, unknown>
  financialData: Record<string, unknown>
  specifications?: Record<string, unknown>
  complianceData?: Record<string, unknown>
  maintenanceSchedule?: Record<string, unknown>
}

const illustrative = (extra: Record<string, unknown> = {}) => ({
  valuation: { method: "illustrative_mark", note: "Sample value, not a market price", ...extra },
})

export const STARTER_ASSETS: StarterAssetDefinition[] = [
  // Digital assets
  {
    key: "btc",
    name: "Bitcoin (BTC) Holding",
    description: "Sample self-custodied Bitcoin position.",
    assetType: "digital",
    category: "cryptocurrency",
    assetClass: "cryptocurrency",
    currency: "USD",
    quantity: 0.5,
    purchaseCost: 30000,
    currentValue: 45000,
    purchaseDate: "2024-03-15",
    riskScore: 0.7,
    identifiers: { ticker: "BTC", chain: "bitcoin", network: "mainnet" },
    financialData: {
      ...illustrative(),
      custody: { type: "self_custody", wallet_type: "hardware" },
      cost_basis_method: "fifo",
    },
    complianceData: { jurisdiction: "US", reporting: ["8949", "FBAR_not_required"], travel_rule: "above_threshold" },
  },
  {
    key: "eth",
    name: "Ethereum (ETH) Holding",
    description: "Sample Ethereum position that is eligible for staking.",
    assetType: "digital",
    category: "cryptocurrency",
    assetClass: "cryptocurrency",
    currency: "USD",
    quantity: 8,
    purchaseCost: 16000,
    currentValue: 24000,
    purchaseDate: "2024-06-01",
    riskScore: 0.65,
    identifiers: { ticker: "ETH", chain: "ethereum", network: "mainnet", chain_id: 1 },
    financialData: {
      ...illustrative(),
      custody: { type: "self_custody", wallet_type: "hardware" },
      staking: { eligible: true, staked: false },
      cost_basis_method: "fifo",
    },
    complianceData: { jurisdiction: "US", reporting: ["8949"], travel_rule: "above_threshold" },
  },
  {
    key: "usdc",
    name: "USDC Stablecoin Balance",
    description: "Sample USD-pegged stablecoin balance used for settlement and treasury liquidity.",
    assetType: "digital",
    category: "stablecoin",
    assetClass: "stablecoin",
    currency: "USD",
    quantity: 25000,
    purchaseCost: 25000,
    currentValue: 25000,
    purchaseDate: "2025-01-10",
    riskScore: 0.15,
    identifiers: {
      ticker: "USDC",
      chain: "ethereum",
      network: "mainnet",
      token_standard: "ERC-20",
      contract_address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      decimals: 6,
    },
    financialData: {
      ...illustrative({ method: "peg", peg: "USD" }),
      issuer: "Circle",
      reserve_backing: "cash_and_us_treasuries",
      custody: { type: "self_custody", wallet_type: "multisig" },
    },
    complianceData: { jurisdiction: "US", issuer_freeze_capability: true },
  },
  {
    key: "sui",
    name: "Sui (SUI) Holding",
    description: "Sample native SUI coin balance on the Sui network.",
    assetType: "digital",
    category: "cryptocurrency",
    assetClass: "cryptocurrency",
    currency: "USD",
    quantity: 10000,
    purchaseCost: 12000,
    currentValue: 15000,
    purchaseDate: "2025-02-20",
    riskScore: 0.75,
    identifiers: {
      ticker: "SUI",
      chain: "sui",
      network: "mainnet",
      coin_type: "0x2::sui::SUI",
      decimals: 9,
    },
    financialData: {
      ...illustrative(),
      custody: { type: "self_custody", wallet_type: "software" },
      staking: { eligible: true, staked: false },
    },
    complianceData: { jurisdiction: "US", travel_rule: "above_threshold" },
  },
  {
    key: "tokenized-tbill",
    name: "Tokenized Treasury Bill Fund",
    description:
      "Sample tokenized real-world asset representing a short-term US Treasury bill fund, held in regulated custody.",
    assetType: "digital",
    category: "tokenized_rwa",
    assetClass: "tokenized_rwa",
    currency: "USD",
    quantity: 100000,
    purchaseCost: 100000,
    currentValue: 100850,
    purchaseDate: "2025-05-05",
    riskScore: 0.1,
    identifiers: { chain: "canton", token_standard: "CIP-56", underlying: "US Treasury bills" },
    financialData: {
      ...illustrative({ method: "nav", nav_per_unit: 1.0085 }),
      yield: { type: "accrued_income", distribution: "monthly" },
      custody: { type: "regulated_custodian", structure: "co_signed_vault" },
      settlement: { cycle: "T+0", venue: "canton" },
      redemption: { window: "daily", notice_days: 1 },
    },
    complianceData: {
      jurisdiction: "US",
      kyc_required: true,
      transfer_restrictions: "accredited_investors_only",
      exemption: "Reg D 506(c)",
    },
  },

  // Traditional finance
  {
    key: "operating-checking",
    name: "Operating Checking Account",
    description: "Sample business checking account. Link a bank through Plaid to replace it with a live balance.",
    assetType: "financial",
    category: "cash",
    assetClass: "cash",
    currency: "USD",
    currentValue: 48250.75,
    purchaseDate: "2023-01-09",
    riskScore: 0.05,
    identifiers: { account_mask: "0000" },
    financialData: {
      ...illustrative({ method: "account_balance" }),
      plaid: {
        link_status: "not_linked",
        account_type: "depository",
        account_subtype: "checking",
        mask: "0000",
        institution_name: "Sample Bank",
        currency_code: "USD",
        current_balance: 48250.75,
        available_balance: 47900.75,
      },
      insurance: { scheme: "FDIC", coverage_limit: 250000 },
    },
    complianceData: { jurisdiction: "US", kyc_status: "verified" },
  },
  {
    key: "money-market",
    name: "Treasury Reserve Money Market",
    description: "Sample money market account holding short-term cash reserves.",
    assetType: "financial",
    category: "cash",
    assetClass: "cash",
    currency: "USD",
    currentValue: 150000,
    purchaseCost: 150000,
    purchaseDate: "2024-09-01",
    riskScore: 0.08,
    identifiers: { account_mask: "4321" },
    financialData: {
      ...illustrative({ method: "account_balance" }),
      yield: { type: "apy", rate_pct: 4.0 },
      plaid: {
        link_status: "not_linked",
        account_type: "depository",
        account_subtype: "money market",
        mask: "4321",
        institution_name: "Sample Bank",
        currency_code: "USD",
        current_balance: 150000,
        available_balance: 150000,
      },
    },
    complianceData: { jurisdiction: "US", kyc_status: "verified" },
  },
  {
    key: "aapl",
    name: "Apple Inc. (AAPL) Shares",
    description: "Sample brokerage equity position in a US large-cap stock.",
    assetType: "financial",
    category: "equity",
    assetClass: "equity",
    currency: "USD",
    quantity: 120,
    purchaseCost: 18000,
    currentValue: 26400,
    purchaseDate: "2023-08-14",
    riskScore: 0.35,
    identifiers: {
      ticker: "AAPL",
      exchange: "NASDAQ",
      isin: "US0378331005",
      cusip: "037833100",
    },
    financialData: {
      ...illustrative(),
      security_type: "common_stock",
      settlement: { cycle: "T+1" },
      cost_basis_method: "fifo",
      plaid: {
        link_status: "not_linked",
        account_type: "investment",
        account_subtype: "brokerage",
        institution_name: "Sample Brokerage",
        currency_code: "USD",
      },
    },
    complianceData: { jurisdiction: "US", reporting: ["1099-B", "1099-DIV"] },
  },
  {
    key: "spy",
    name: "SPDR S&P 500 ETF (SPY) Shares",
    description: "Sample brokerage position in a broad US equity index ETF.",
    assetType: "financial",
    category: "fund",
    assetClass: "fund",
    currency: "USD",
    quantity: 60,
    purchaseCost: 27000,
    currentValue: 36000,
    purchaseDate: "2024-01-22",
    riskScore: 0.3,
    identifiers: {
      ticker: "SPY",
      exchange: "NYSE Arca",
      isin: "US78462F1030",
      cusip: "78462F103",
    },
    financialData: {
      ...illustrative(),
      security_type: "etf",
      settlement: { cycle: "T+1" },
      cost_basis_method: "fifo",
      plaid: {
        link_status: "not_linked",
        account_type: "investment",
        account_subtype: "brokerage",
        institution_name: "Sample Brokerage",
        currency_code: "USD",
      },
    },
    complianceData: { jurisdiction: "US", reporting: ["1099-B", "1099-DIV"] },
  },
  {
    key: "treasury-note",
    name: "US Treasury Note (Sample)",
    description: "Sample fixed-income position: a medium-term US Treasury note held to maturity.",
    assetType: "financial",
    category: "fixed_income",
    assetClass: "fixed_income",
    currency: "USD",
    quantity: 100,
    purchaseCost: 98500,
    currentValue: 99200,
    purchaseDate: "2024-11-15",
    riskScore: 0.1,
    identifiers: { issuer: "US Department of the Treasury", security_type: "treasury_note" },
    financialData: {
      ...illustrative({ method: "mark_to_market" }),
      face_value: 100000,
      coupon: { rate_pct: 4.25, frequency: "semiannual" },
      maturity_date: "2029-11-15",
      credit_rating: { agency: "S&P", rating: "AA+" },
      settlement: { cycle: "T+1" },
      accounting: { classification: "held_to_maturity" },
    },
    complianceData: { jurisdiction: "US", tax_treatment: "federal_taxable_state_exempt" },
  },

  // Real-world assets, so the health-check workflow has something to monitor
  {
    key: "office-building",
    name: "Commercial Office Building",
    description: "Sample income-producing commercial property with a scheduled maintenance plan.",
    assetType: "building",
    category: "real_estate",
    assetClass: "real_estate",
    currency: "USD",
    purchaseCost: 2400000,
    currentValue: 2750000,
    purchaseDate: "2021-04-30",
    depreciationRate: 2.56,
    riskScore: 0.25,
    identifiers: { parcel_type: "commercial" },
    financialData: {
      ...illustrative({ method: "appraisal", appraised_on: "2026-06-30" }),
      income: { type: "rent", occupancy_pct: 92 },
      financing: { type: "mortgage", lien_position: 1 },
    },
    specifications: { floors: 4, rentable_sqft: 28000, year_built: 2004 },
    complianceData: { jurisdiction: "US", zoning: "commercial", inspections: "current" },
    maintenanceSchedule: { hvac_inspection: "annual", roof_inspection: "annual", elevator_service: "quarterly" },
  },
  {
    key: "forklift",
    name: "Warehouse Forklift",
    description: "Sample electric forklift with a usage-based service interval.",
    assetType: "equipment",
    category: "material_handling",
    assetClass: "equipment",
    currency: "USD",
    purchaseCost: 38000,
    currentValue: 27500,
    purchaseDate: "2023-05-02",
    depreciationRate: 15,
    riskScore: 0.2,
    identifiers: { serial_number: "SAMPLE-FL-0001" },
    financialData: {
      ...illustrative({ method: "straight_line_depreciation" }),
      insurance: { covered: true },
    },
    specifications: { power: "electric", lift_capacity_kg: 2500, mast_height_m: 4.5 },
    complianceData: { operator_certification_required: true },
    maintenanceSchedule: { service_interval_hours: 250, battery_check: "monthly" },
  },
]
