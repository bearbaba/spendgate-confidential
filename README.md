# SpendGate Confidential — BNB Chain Privacy Hackathon (NEAR Intents track, $10,000)

AI agents pay vendors from a confidential balance, but the agent never sees the
owner's budget or allowlist. SpendGate evaluates every payment intent against a
sealed owner policy and returns only ALLOW / REVIEW / BLOCK with reason codes
(selective disclosure). Approved intents execute through NEAR Confidential
Intents (`confidential: true` policy, confidential destinations only).

- Engine: `src/engine.mjs` — cumulative daily budget (split payments cannot
  bypass), distinct-evidence counting, per-tx limit, owner-approval threshold.
- Tests: 8/8 green (`node --test`).
- Reuse disclosure: gate concept from SpendProof; this codebase, policy model
  and NEAR Intents mapping are new for this hackathon.
- Deadline: Jan 15, 2027 23:59 UTC. Submission needs codebase, app website,
  X post, video pitch (HackQuest).

## Live
- App: https://bearbaba.github.io/spendgate-confidential/ (sidebar: Live Gate, NEAR dry-run, Sealed policy, Audit, How it works)
- NEAR dry-run: `node scripts/near-dry-run.mjs` — real signed 1Click dry quote (evidence in `media/near-dry-run-evidence.txt`). Confidential quotes require JWT; production holds it server-side.
- Video pitch: `media/spendgate-pitch.mp4` (real screen recording of the live app).
- X post draft: `X-POST-DRAFT.md`.
