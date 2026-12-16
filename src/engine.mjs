// SpendGate Confidential: pre-payment gate for AI agents on NEAR Confidential Intents.
// Owner policy is sealed; the agent sees only ALLOW / REVIEW / BLOCK, never the budget or allowlist.
export function evaluate(req, policy, spentTodayUsd = 0) {
  const evidence = new Set(req.evidenceIds ?? []);
  const reasons = [];
  if (policy.frozen) return verdict('BLOCK', ['agent frozen by owner']);
  if (!policy.actions.includes(req.action)) reasons.push('action not in owner policy');
  if (!policy.assets.includes(req.asset)) reasons.push('asset not in owner policy');
  const dest = policy.destinations.find(d => d.address === req.destination);
  if (!dest) reasons.push('destination not allowlisted');
  if (dest && !dest.confidential) reasons.push('destination must be confidential');
  if (req.amountUsd > policy.perTxLimitUsd) reasons.push('exceeds per-transaction limit');
  if (spentTodayUsd + req.amountUsd > policy.dailyBudgetUsd) reasons.push('exceeds daily budget');
  if (evidence.size < policy.minEvidence) reasons.push('insufficient distinct evidence');
  if (reasons.length) return verdict('BLOCK', reasons);
  if (req.amountUsd > policy.reviewAboveUsd) return verdict('REVIEW', ['owner approval required above threshold']);
  return verdict('ALLOW', ['within sealed owner policy']);
}
function verdict(decision, reasons) {
  // Selective disclosure: decision + reason codes only. Budget/allowlist never leave the gate.
  return { decision, reasons, paymentExecuted: false, disclosed: ['decision','reasonCodes'] };
}
export function toNearPolicy(p) {
  return { frozen: p.frozen, confidential: true, actions: p.actions,
    destinations: p.destinations.map(d => ({ address: d.address, confidential: true })),
    budget: { daily_usd: String(p.dailyBudgetUsd) } };
}
