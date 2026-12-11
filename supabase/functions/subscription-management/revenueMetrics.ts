type RevenueTransaction = {
  amount_cents: number
  completed_at: string | null
  metadata: unknown
  plan_id: string | null
  status: string
}

type RevenuePlan = {
  billing_interval: string
  id: string
}

type RevenueMetrics = {
  verifiedSucceeded: number
  verifiedCollectedCents: number
  currentMonthCents: number
  monthlyPlanCollectedCents: number
  annualPlanCollectedCents: number
  netCollectedAvailable: boolean
  refundsAvailable: boolean
}

export function hasVerificationMarker(row: RevenueTransaction): boolean {
  return isRecord(row.metadata) &&
    row.metadata.verified_by === "paystack_transaction_verify"
}

export function isVerifiedPayment(row: RevenueTransaction): boolean {
  return row.status === "succeeded" && hasVerificationMarker(row)
}

export function isVerifiedCollection(row: RevenueTransaction): boolean {
  return (
    row.status === "succeeded" ||
    row.status === "refunded" ||
    row.status === "partially_refunded"
  ) && hasVerificationMarker(row)
}

export function calculateRevenueMetrics(
  transactions: RevenueTransaction[],
  plans: RevenuePlan[],
  currentMonthStart: string,
  now: number,
): RevenueMetrics {
  const collections = transactions.filter(isVerifiedCollection)
  const monthStart = Date.parse(currentMonthStart)
  const planById = new Map(plans.map((plan) => [plan.id, plan]))
  const currentMonthCollections = collections.filter((row) => {
    if (!row.completed_at) return false
    const completedAt = Date.parse(row.completed_at)
    return Number.isFinite(completedAt) &&
      completedAt >= monthStart &&
      completedAt <= now
  })

  return {
    verifiedSucceeded: transactions.filter(isVerifiedPayment).length,
    verifiedCollectedCents: sumAmount(collections),
    currentMonthCents: sumAmount(currentMonthCollections),
    monthlyPlanCollectedCents: sumAmount(
      collections.filter((row) =>
        planById.get(row.plan_id ?? "")?.billing_interval === "monthly"
      ),
    ),
    annualPlanCollectedCents: sumAmount(
      collections.filter((row) =>
        planById.get(row.plan_id ?? "")?.billing_interval === "annually"
      ),
    ),
    netCollectedAvailable: false,
    refundsAvailable: false,
  }
}

function sumAmount(rows: RevenueTransaction[]): number {
  return rows.reduce((sum, row) => sum + row.amount_cents, 0)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
