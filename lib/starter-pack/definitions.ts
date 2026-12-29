// Bump when templates or workflows below change. Users on an older version get
// only the new items on their next provisioning run; nothing already created is touched.
export const STARTER_PACK_VERSION = 2

export const STARTER_PACK_SETTINGS_TYPE = "starter_pack"

// Keys are system_agent_templates.template_id values.
export const STARTER_AGENT_TEMPLATE_IDS = [
  "monitoring-agent-001",
  "alert-generator-001",
  "performance-analyst-001",
  "maintenance-predictor-001",
  "compliance-analyzer-001",
  "asset-valuator-001",
  "task-optimizer-001",
  "inventory-optimizer-001",
] as const

export type StarterAgentTemplateId = (typeof STARTER_AGENT_TEMPLATE_IDS)[number]

export interface StarterWorkflowStep {
  id: string
  name: string
  description: string
  agentTemplateId: StarterAgentTemplateId
  query: string
  next: string[]
}

export interface StarterWorkflowDefinition {
  key: string
  name: string
  description: string
  triggerType: "manual"
  steps: StarterWorkflowStep[]
}

// Queries use the executor's ${...} syntax. Agent results expose `finalResponse`,
// and any selected assets are appended to the query automatically as asset context.
export const STARTER_WORKFLOWS: StarterWorkflowDefinition[] = [
  {
    key: "asset-health-check",
    name: "Asset Health Check",
    description:
      "Monitors the selected assets, predicts upcoming maintenance needs, then raises prioritized alerts.",
    triggerType: "manual",
    steps: [
      {
        id: "monitor",
        name: "Monitor asset condition",
        description: "Review current condition and flag anomalies.",
        agentTemplateId: "monitoring-agent-001",
        query: "Review the current condition and performance of the selected assets and flag any anomalies.",
        next: ["predict"],
      },
      {
        id: "predict",
        name: "Predict maintenance needs",
        description: "Estimate upcoming maintenance from the monitoring findings.",
        agentTemplateId: "maintenance-predictor-001",
        query:
          "Using these monitoring findings, predict upcoming maintenance needs and their urgency:\n\n${results.monitor.finalResponse}",
        next: ["alert"],
      },
      {
        id: "alert",
        name: "Generate alerts",
        description: "Turn the findings into a prioritized alert list.",
        agentTemplateId: "alert-generator-001",
        query:
          "Produce a prioritized list of alerts from the monitoring findings and maintenance predictions below.\n\nMonitoring:\n${results.monitor.finalResponse}\n\nMaintenance:\n${results.predict.finalResponse}",
        next: [],
      },
    ],
  },
  {
    key: "valuation-compliance-review",
    name: "Valuation and Compliance Review",
    description: "Estimates the value of the selected assets, then reviews the result for compliance concerns.",
    triggerType: "manual",
    steps: [
      {
        id: "valuation",
        name: "Estimate asset value",
        description: "Produce a valuation estimate with stated assumptions.",
        agentTemplateId: "asset-valuator-001",
        query: "Estimate the current value of the selected assets and state the assumptions you relied on.",
        next: ["compliance"],
      },
      {
        id: "compliance",
        name: "Review compliance",
        description: "Check the valuation for compliance and reporting concerns.",
        agentTemplateId: "compliance-analyzer-001",
        query:
          "Review this valuation for compliance, disclosure and reporting concerns:\n\n${results.valuation.finalResponse}",
        next: [],
      },
    ],
  },
]
