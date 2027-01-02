# VYBE CONNECT — Virtual Gifts Specification (Audit Gaps Resolved)

This document resolves the 5 blueprint audit items and locks the production contract with the live codebase (`src/data/giftCatalogue.ts`, `server/store.ts`, `server/sqlDb.ts`).

## 1. Authoritative Database Source of Truth (SQLite Ledger)
- **Single source of truth:** **SQLite** (`server/sqlDb.ts`, executed via `runInSqlTransaction`) is the sole authoritative database for wallet debits/credits, gift transactions, creator earnings ledger, platform commission ledger, and payout receipts.
- **Firestore role:** Firestore holds **read-only projections / UX sync metadata** (profiles, posts, feed, status/presence metadata). Never perform split financial ledger writes across SQLite and Firestore without an outbox pattern.

## 2. Exact VC → USD Conversion & 70/30 Accounting Policy
- **Conversion anchor:** `100 VC = $1.00 USD` (`1 VC = $0.01 USD`).
- **Deduction order (`bonusDeductionOrder: 'bonus_first'`):** Promotional **Bonus VC** is always consumed before **Purchased VC**.
- **Cash eligibility:** Promotional **Bonus VC** yields **`0%` withdrawable creator cash** (`bonusCashEligibilityPercent: 0`). Only Purchased VC generates withdrawable earnings.
- **Revenue split basis (`creatorShareBasis: 'net_post_fee_usd'`):** The **70% Creator / 30% Platform** split is calculated on **net post-fee revenue** (after app store, payment gateway, and tax deductions) so gateway/store fees can never produce negative margins.

## 3. Animation Asset Pipeline (`GIFT_ANIMATION_PIPELINE_SPEC`)
- **Lightweight / vector gifts** (Rose, Heart, Fire, Crown): **Lottie / dotLottie** or **Rive**.
- **Heavy / showcase gifts** (Galaxy, VYBE Star): Compressed alpha **WebM / HEVC / SVGA**.
- **Fallbacks:** Static **WebP** plus strict `prefers-reduced-motion` compliance. Raw 4K video assets are disallowed on mobile/PWA clients to prevent frame drops and battery drain.

## 4. Concurrency & Live Fan-Out Controls (`LIVE_GIFT_FANOUT_POLICY`)
- **Balance locking:** Every debit/credit executes inside an atomic SQLite transaction (`runInSqlTransaction`) with non-negative balance assertions and unique `client_request_id` idempotency keys.
- **Combo batching & WS protection:** Live stream gifts batch rapid taps into combos (e.g., `"Rose x5"`) inside a `1200ms` window (capped at `99` per badge), queue at most `6` active celebrations client-side, and trigger burst-gifting fraud alerts at `15+` gifts per 30 seconds.

## 5. Chargeback & Refund Holding Window
- **Default hold:** `creatorEarningsHoldDays: 7` (configurable between **7 and 14 days**).
- **Server enforcement helper:** `getCreatorClearanceBreakdown(uid, handle)` in `server/store.ts` partitions `availableEarningsKes` into `heldForChargebackKes` (inside the 7–14 day clearance window) and `clearedEarningsKes` (safe for payout settlement).

## Rollout Stages
1. **Phase 1:** Catalogue + atomic server transaction + wallet/ledger integration
2. **Phase 2:** Private chat gifting + notifications + gift history
3. **Phase 3:** Live stream gifting + combo throttling + animations
4. **Phase 4:** Admin panel + leaderboards + international payout settlement
