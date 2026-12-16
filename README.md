# SpendGate Confidential

### A pre-payment gate for AI agents paying from a confidential balance

**BNB Chain Privacy Hackathon · NEAR Intents track ($10,000)**
**Live app:** https://bearbaba.github.io/spendgate-confidential/
**Video pitch:** [`media/spendgate-pitch.mp4`](media/spendgate-pitch.mp4) (37s, real screen recording of the live app)

> The agent proposes. The gate decides. The budget stays sealed.
> The agent receives exactly one thing back: **ALLOW / REVIEW / BLOCK** plus reason codes — never the owner's budget, allowlist, or thresholds.

---

## The problem

NEAR Confidential Intents let an AI agent pay vendors from a **confidential balance**: amounts, counterparties, and balances are hidden from the public chain. That solves *public* privacy — but it creates a new question the moment you hand an agent spending power:

**Who checks the payment before it moves, and what does the agent learn while being checked?**

Two failure modes appear immediately:

1. **Unbounded agent spend.** A prompt-injected, buggy, or simply over-eager agent can drain a balance in many small, individually plausible payments. Per-transaction limits alone do not stop split payments; duplicate invoices can be replayed as "evidence" for repeated payouts.
2. **Policy leakage.** The obvious fix — give the agent the owner's rules so it can self-check — leaks exactly what confidentiality was supposed to protect. If the agent knows the daily budget is $100 and the allowlist contains three vendors, that information lives in prompts, logs, and model context, one injection away from exfiltration. An agent that knows its own limit can also *probe* up to it.

Confidential execution needs a confidential **authorization** layer in front of it: a gate that knows the owner's policy, evaluates every intent against it, and discloses the minimum possible information back to the agent.

## The solution

SpendGate Confidential is that gate. The owner seals a spending policy with the gate; the agent submits payment intents; the gate returns a verdict and nothing else.

**Sealed owner policy** (never shown to the agent):

| Rule | What it stops |
|---|---|
| **Cumulative daily budget** | Split payments: spend is accumulated across the day, so ten $10 payments cannot bypass a $100 cap |
| **Per-transaction limit** | A single oversized payment, even within the daily budget |
| **Distinct-evidence counting** | Invoice replay: evidence IDs are deduplicated (`new Set(...)`), so `["e1","e1"]` counts once |
| **Destination allowlist, confidential-only** | Payments to unknown addresses, and any destination that is not itself confidential (which would break the privacy chain) |
| **Action / asset allowlists** | The agent swapping or transferring assets the owner never authorized |
| **REVIEW threshold** | Amounts above an owner-set line require explicit owner approval before execution |
| **Freeze kill-switch** | One owner action blocks every subsequent intent |

**Verdict contract** — the complete disclosure to the agent:

```json
{ "decision": "ALLOW | REVIEW | BLOCK",
  "reasons": ["reason codes only"],
  "paymentExecuted": false,
  "disclosed": ["decision", "reasonCodes"] }
```

`paymentExecuted` is **always `false` at the gate**. SpendGate authorizes; it does not move funds. Execution is a separate, owner-granted step through NEAR Confidential Intents, so a compromised gate response alone cannot spend.

Only an `ALLOW` (or an owner-approved `REVIEW`) proceeds to execution, where the policy is mapped to NEAR's confidential form (`confidential: true`, every destination forced confidential — see `toNearPolicy` in [`src/engine.mjs`](src/engine.mjs)).

## Architecture

```
                        ┌─────────────────────────────────────────────┐
                        │              OWNER (human)                  │
                        │  seals policy · approves REVIEW · freeze    │
                        └──────────────┬──────────────────────────────┘
                                       │ policy (off-chain, sealed)
                                       ▼
┌──────────────┐   payment    ┌──────────────────┐   verdict    ┌──────────────┐
│   AI AGENT   │ ── intent ──▶│    SPENDGATE     │ ── ALLOW / ─▶│   AI AGENT   │
│ (untrusted)  │              │  evaluate()      │   REVIEW /   │ sees verdict │
└──────────────┘              │  cumulative cap  │   BLOCK only │ + reasons    │
                              │  distinct evid.  │              └──────┬───────┘
                              │  allowlists      │                     │ ALLOW only
                              └────────┬─────────┘                     ▼
                                       │ hashes only        ┌────────────────────┐
                                       ▼                    │ NEAR Confidential  │
                        ┌──────────────────────────┐        │ Intents execution  │
                        │  BNB Chain               │        │ confidential:true  │
                        │  PolicyRegistry.sol      │        │ confidential dest. │
                        │  · policy commitment     │        │ confidential bal.  │
                        │  · intent/receipt hashes │        └────────────────────┘
                        │  · freeze flag (public)  │
                        │  · verifyCommitment()    │◀── auditor: owner reveals
                        └──────────────────────────┘    policy + salt, hash
                                                        must match on-chain
```

Three layers, three jobs:

1. **SpendGate engine** ([`src/engine.mjs`](src/engine.mjs)) — pure, dependency-free evaluation of an intent against the sealed policy and the day's accumulated spend. This is the authorization decision.
2. **NEAR Confidential Intents** — execution. Approved intents settle from the confidential balance to confidential destinations only, so the payment itself stays private end-to-end.
3. **BNB Chain `PolicyRegistry`** ([`contracts/PolicyRegistry.sol`](contracts/PolicyRegistry.sol)) — public anchoring without disclosure. Only hashes go on-chain (see Privacy model), giving anyone a tamper-evident record that a policy existed and verdicts happened, while revealing none of their contents.

The live web app demonstrates all three surfaces: **Live Gate** (evaluate intents against a sealed demo policy), **NEAR dry-run** (a real signed 1Click quote from the live API), **Sealed policy** (what the agent does and does not see), **Audit trail** (every verdict hashed with SHA-256 in-browser), and **How it works**.

## Privacy model

### What each party learns

| Information | Agent | Public (incl. BNB Chain) | Auditor (owner-authorized) | Gate server |
|---|---|---|---|---|
| Verdict (ALLOW / REVIEW / BLOCK) | ✅ | ✅ decision enum only, anchored on BNB | ✅ | ✅ |
| Reason codes | ✅ | ❌ | ✅ | ✅ |
| Daily budget / per-tx limit / REVIEW threshold | ❌ | ❌ | ✅ on reveal | ✅ (sealed policy) |
| Destination allowlist | ❌ | ❌ | ✅ on reveal | ✅ |
| Payment amount & destination | its own intent only | ❌ (hash only) | ✅ on reveal | ✅ |
| Confidential balance | ❌ | ❌ | ❌ | ❌ |
| That a policy exists / verdict count / freeze state | freeze via BLOCKs | ✅ | ✅ | ✅ |

### Selective disclosure

The verdict object is constructed to contain *only* `decision`, `reasons`, `paymentExecuted: false`, and an explicit `disclosed` manifest. There is no code path that returns budget, allowlist, or threshold values — and a test enforces it (`no budget leaked`: the serialized verdict must not contain the budget figure).

Reason codes are deliberately coarse ("exceeds daily budget", not "exceeds daily budget by $37.50 of $100"). One honest caveat: repeated probing can still let an agent *binary-search* a threshold over many attempts. Rate-limiting intents and alerting the owner on repeated BLOCKs are the mitigations; they are on the roadmap, not claimed as built.

### Commitment scheme (BNB Chain anchor)

`PolicyRegistry` stores hashes, never contents:

- `policyCommitment = keccak256(sealed policy JSON ‖ owner salt)` — registered once via `registerPolicy(agent, commitment)`.
- `intentHash = keccak256(payment intent JSON ‖ agent salt)` and `receiptHash = keccak256(intent ‖ verdict ‖ timestamp)` — anchored per verdict via `recordVerdict(...)`, which only the owner or the registered agent may call.
- `verifyCommitment(policyId, sealedPolicy, salt)` — an auditor flow: the owner reveals the policy JSON and salt **off-chain** to a chosen auditor; anyone can check the hash matches what was registered on-chain, proving exactly which policy was in force, without the policy ever having been public.
- `setFrozen(policyId, frozen)` — the owner kill-switch. The freeze itself is public on-chain, so an agent cannot plausibly claim it never happened; the gate BLOCKs every intent while frozen.

Because only salted hashes are stored, the on-chain trail cannot be mined for the owner's budget, vendor list, amounts, or destinations — while still being tamper-evident: a gate that quietly changed the policy or rewrote a verdict would produce hashes that no longer match the anchor.

### Demo vs. production disclosure

In the public demo, the "sealed" policy is visible in the page so judges can verify the logic, and audit hashing (SHA-256) happens in-browser with session-only state. In production the policy lives only on the gate server (see Trust assumptions), the agent talks to the gate over an authenticated API, and verdicts anchor to `PolicyRegistry` on BNB Chain.

## Trust assumptions — stated plainly

- **The gate server is trusted with the policy.** It holds the sealed policy (budget, allowlist, thresholds) and evaluates intents. A compromised gate server could leak the policy or return false ALLOWs. The BNB commitment anchor makes policy substitution *detectable* after the fact; it does not prevent a malicious gate in real time. This is a trusted-server design today, not a TEE/ZK design — hardening the gate (TEE attestation or ZK proof of correct evaluation against the commitment) is the main roadmap item.
- **The gate server holds the NEAR 1Click JWT.** Confidential quotes require an authenticated partner token (the public API returns 401 without one); production keeps that token server-side and sends `confidentiality: "basic"`. The token never reaches the agent or the browser.
- **NEAR Confidential Intents are trusted for execution privacy.** Balance confidentiality, confidential destinations, and settlement privacy are NEAR's guarantees, not SpendGate's. SpendGate's job ends at authorization.
- **The BNB registry anchors; it does not enforce.** `PolicyRegistry` cannot stop a payment — it records commitments and verdict hashes and exposes the freeze flag. Enforcement happens at the gate (BLOCK) and at execution (only ALLOW proceeds). Anyone claiming the registry "enforces the budget on-chain" would be overselling; it provides auditability and non-repudiation.
- **Demo state is ephemeral.** The live app keeps audit entries in browser-session memory and uses a demo policy. There is no production account system, persistence, or real-money execution in this submission, and no payment has ever been executed by the gate (`paymentExecuted: false` everywhere).
- **The agent is untrusted.** It may be prompt-injected or malfunctioning; the design assumes it will probe, split payments, and replay evidence, and the policy rules above are aimed at exactly those behaviors.

## Evidence — what exists today

| Claim | Artifact | Status |
|---|---|---|
| Gate engine: cumulative budget, distinct evidence, per-tx limit, REVIEW threshold, freeze, no-leak verdict, NEAR confidential mapping | [`src/engine.mjs`](src/engine.mjs), [`test/engine.test.mjs`](test/engine.test.mjs) | ✅ **8/8 tests pass** (`node --test`) |
| Live app: Live Gate, NEAR dry-run, sealed policy, SHA-256 audit trail | https://bearbaba.github.io/spendgate-confidential/ | ✅ Live |
| Real NEAR Intents 1Click quote (signed, `dry: true`, no deposit address, no funds moved) | [`scripts/near-dry-run.mjs`](scripts/near-dry-run.mjs), [`media/near-dry-run-evidence.txt`](media/near-dry-run-evidence.txt) | ✅ Captured: 10.0 USDC → 4.2289… wNEAR ($9.98), est. 47s, signed `ed25519:2Vg9qKQ8u5MuYx43…`, 2026-12-16 |
| Confidential 1Click quote | — | ⚠️ Requires partner JWT (401 unauthenticated); production holds it server-side. The captured dry-run is a standard signed quote, labeled as such — not presented as a confidential quote |
| BNB Chain `PolicyRegistry` (commitments, verdict anchoring, freeze, auditor verify) | [`contracts/PolicyRegistry.sol`](contracts/PolicyRegistry.sol), [`scripts/deploy-bnb-testnet.mjs`](scripts/deploy-bnb-testnet.mjs) | ✅ **Deployed on BSC testnet (chain 97):** [`0x0C2ce5EC0908090289F9a8c24e25c4785C9D6d3c`](https://testnet.bscscan.com/address/0x0C2ce5EC0908090289F9a8c24e25c4785C9D6d3c). Sealed-policy commitment registered, ALLOW/REVIEW/BLOCK verdicts anchored, `verifyCommitment` read back **true** on-chain. Deploy tx [`0x7b20402ac6a5be10e25617d1468245b52d4e272babaaf0946561b0002d384bae`](https://testnet.bscscan.com/tx/0x7b20402ac6a5be10e25617d1468245b52d4e272babaaf0946561b0002d384bae); full record in `deployments/bsc-testnet.json` |
| Video pitch (real screen recording of the live app) | [`media/spendgate-pitch.mp4`](media/spendgate-pitch.mp4) | ✅ 37s |
| Pitch deck | [`pitch-deck.html`](pitch-deck.html) / `pitch-deck.pdf` | ✅ |
| X post | [`X-POST-DRAFT.md`](X-POST-DRAFT.md) | 📝 Drafted; posted at submission time |

## Run it

No dependencies. Node ≥ 18.

```bash
# 1. Engine tests (8/8)
node --test

# 2. Real NEAR Intents 1Click dry-run quote (signed, dry:true, no funds move)
node scripts/near-dry-run.mjs
# → DRY QUOTE OK 10.0 USDC -> 4.2289… wNEAR ($9.98) est 47s sig ed25519:…

# 3. Live app — open index.html in a browser, or visit the hosted version
#    https://bearbaba.github.io/spendgate-confidential/

# 4. Deploy PolicyRegistry to BSC testnet (chain 97)
#    Requires tBNB gas in the deployer wallet; exits with NO_GAS otherwise.
node scripts/deploy-bnb-testnet.mjs
# → writes deployments/bsc-testnet.json with address, tx hashes, read-back proof
```

The engine in isolation:

```js
import { evaluate, toNearPolicy } from './src/engine.mjs';

const policy = { frozen: false, actions: ['transfer', 'swap'],
  assets: ['nep141:wrap.near'],
  destinations: [{ address: 'vendor.near', confidential: true }],
  perTxLimitUsd: 50, dailyBudgetUsd: 100, reviewAboveUsd: 25, minEvidence: 2 };

evaluate({ action: 'transfer', asset: 'nep141:wrap.near',
  destination: 'vendor.near', amountUsd: 10,
  evidenceIds: ['invoice-1042', 'delivery-proof-88'] }, policy, /* spentTodayUsd */ 95);
// → { decision: 'BLOCK', reasons: ['exceeds daily budget'],
//     paymentExecuted: false, disclosed: ['decision', 'reasonCodes'] }
//   Split payments cannot bypass the cumulative cap — and the agent
//   learns nothing about the $100 budget or the $95 already spent.
```

## Repository layout

```
src/engine.mjs                  Gate engine: evaluate() + toNearPolicy()
test/engine.test.mjs            8 tests: allow / review / block paths, no-leak
contracts/PolicyRegistry.sol    BNB Chain hash anchor: commitments, verdicts,
                                freeze kill-switch, verifyCommitment()
scripts/near-dry-run.mjs        Real signed 1Click dry quote (no funds move)
scripts/deploy-bnb-testnet.mjs  BSC testnet deploy + sample verdicts + read-back
index.html                      Live app (GitHub Pages)
media/near-dry-run-evidence.txt Captured dry-run quote output
media/spendgate-pitch.mp4       Video pitch (real screen recording)
pitch-deck.html / .pdf          Pitch deck
X-POST-DRAFT.md                 X post draft for submission
```

## Roadmap to submission

Submission opens **2027-01-01**; deadline **2027-01-15 23:59 UTC** (06:59, 16/01/2027 Vietnam time). The submission is four links:

1. **Codebase** — this repository. ✅ BSC testnet deployment live: [`0x0C2ce5EC0908090289F9a8c24e25c4785C9D6d3c`](https://testnet.bscscan.com/address/0x0C2ce5EC0908090289F9a8c24e25c4785C9D6d3c).
2. **App website** — https://bearbaba.github.io/spendgate-confidential/ ✅ live.
3. **X post** — drafted in [`X-POST-DRAFT.md`](X-POST-DRAFT.md); posted from the project account at submission time, link added here.
4. **Video pitch** — [`media/spendgate-pitch.mp4`](media/spendgate-pitch.mp4) ✅ recorded from the real app; uploaded and linked at submission.

Beyond the hackathon: authenticated gate API with per-agent keys and intent rate-limiting (anti-probing), owner approval flow for REVIEW verdicts (push notification + signed approval), persistent audit store anchored to `PolicyRegistry` on BNB mainnet, and TEE/ZK hardening so correct evaluation against the sealed commitment is provable rather than trusted.

## Reuse disclosure

The pre-payment gate *concept* comes from the author's earlier SpendProof project. This codebase, the sealed-policy model (cumulative budget, distinct evidence, confidential-only destinations), the NEAR Confidential Intents mapping, the BNB Chain `PolicyRegistry`, the web app, and all media are new work built for this hackathon.

## License

MIT
