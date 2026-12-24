import crypto from 'crypto';
import type { PayoutScheduleRunRecord, WithdrawalChannel, WithdrawalChannelDetails } from '../src/types/vybe';
import {
  createCreatorWithdrawalRequest,
  getCreatorKycProfile,
  getEconomyConfig,
  getMonthCycleKey,
  getNextMonthlyPayoutDate,
  getUserAccountByUid,
  getWithdrawalPolicyBounds,
  hasCompletedMonthlyCycleRun,
  hasCreatorMonthlyPayout,
  listEligibleMonthlyPayoutCreators,
  recordPayoutScheduleRun,
  transitionWithdrawalStatus,
} from './store';
import { roundCurrency2 } from '../src/data/giftCatalogue';

export interface PayoutDispatchResult {
  ok: boolean;
  providerReference?: string;
  providerStatus?: string;
  nextStatus?: 'processing' | 'pending' | 'failed';
  error?: string;
}

export interface MonthlyPayoutSchedulerDeps {
  paypalPayoutsEnabled: boolean;
  paypalMode: 'sandbox' | 'live';
  paystackTransfersEnabled: boolean;
  paystackMode: 'test' | 'live';
  dispatchPayPalPayout: (params: {
    reference: string;
    recipientEmail: string;
    netKes: number;
    amountUsd: number;
    kesPerUsd: number;
    note: string;
  }) => Promise<PayoutDispatchResult>;
  dispatchPaystackTransfer: (params: {
    reference: string;
    channel: 'mpesa' | 'bank';
    destination: string;
    accountName: string;
    bankCode?: string;
    netKes: number;
    reason: string;
  }) => Promise<PayoutDispatchResult>;
}

let isMonthlyCycleRunning = false;

export function isMonthlyPayoutDueWindow(now: Date = new Date(), dayOfMonth = 5): boolean {
  const safeDay = Math.max(1, Math.min(28, Math.round(dayOfMonth)));
  const dueAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), safeDay, 9, 0, 0, 0));
  if (now.getTime() < dueAt.getTime()) return false;
  const cycleKey = getMonthCycleKey(now);
  return !hasCompletedMonthlyCycleRun(cycleKey);
}

export async function runMonthlyAutomatedPayoutCycle(params: {
  deps: MonthlyPayoutSchedulerDeps;
  triggerSource: 'scheduler' | 'admin_manual';
  dryRun?: boolean;
  now?: Date;
  actorUid?: string;
  actorHandle?: string;
  cycleKeyOverride?: string;
}): Promise<{ ok: boolean; skippedReason?: string; run?: PayoutScheduleRunRecord }> {
  if (isMonthlyCycleRunning) {
    return { ok: false, skippedReason: 'A monthly payout cycle is already running.' };
  }

  const now = params.now ?? new Date();
  const cfg = getEconomyConfig();
  const bounds = getWithdrawalPolicyBounds(cfg);
  const cycleKey = params.cycleKeyOverride || getMonthCycleKey(now);
  const dryRun = Boolean(params.dryRun);

  if (!dryRun && hasCompletedMonthlyCycleRun(cycleKey)) {
    return {
      ok: false,
      skippedReason: `Monthly payout cycle ${cycleKey} has already been processed.`,
    };
  }

  const anyLiveRail = params.deps.paypalPayoutsEnabled || params.deps.paystackTransfersEnabled;
  const isSandboxMode =
    (params.deps.paypalPayoutsEnabled && params.deps.paypalMode === 'sandbox') ||
    (params.deps.paystackTransfersEnabled && params.deps.paystackMode === 'test');
  const mode: PayoutScheduleRunRecord['mode'] = dryRun
    ? 'dry_run'
    : !anyLiveRail
      ? 'queued'
      : isSandboxMode
        ? 'sandbox'
        : 'live';

  const runId = `prun_${cycleKey}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const run: PayoutScheduleRunRecord = {
    id: runId,
    cycleKey,
    mode,
    triggerSource: params.triggerSource,
    eligibleCount: 0,
    submittedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    totalAmountUsd: 0,
    status: 'running',
    startedAt: now.toISOString(),
    details: [],
  };

  isMonthlyCycleRunning = true;
  if (!dryRun) {
    recordPayoutScheduleRun(run);
  }

  try {
    const candidates = listEligibleMonthlyPayoutCreators(bounds.minKes);
    run.eligibleCount = candidates.length;

    for (const candidate of candidates) {
      const { uid, handle, availableEarningsKes, method } = candidate;
      const acct = getUserAccountByUid(uid);
      if (acct && acct.accountStatus === 'suspended') {
        run.skippedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: 0,
          amountKes: 0,
          action: 'skipped',
          reason: 'Account is suspended.',
        });
        continue;
      }

      const kyc = getCreatorKycProfile(uid);
      if (!kyc.ageVerified || (cfg.requireKycForWithdrawal && kyc.kycStatus !== 'verified')) {
        run.skippedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: 0,
          amountKes: 0,
          action: 'skipped',
          reason: !kyc.ageVerified ? '18+ age verification incomplete.' : 'Creator KYC is not verified.',
        });
        continue;
      }

      if (hasCreatorMonthlyPayout(uid, cycleKey)) {
        run.skippedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: 0,
          amountKes: 0,
          action: 'skipped',
          reason: `Already processed for cycle ${cycleKey}.`,
        });
        continue;
      }

      // Cap a single automatic payout at $15,000 USD equivalent.
      const payoutKes = roundCurrency2(Math.min(availableEarningsKes, bounds.maxKes));
      const payoutUsd = roundCurrency2(payoutKes / bounds.kesPerUsd);
      if (payoutUsd < bounds.minWithdrawalUsd - 0.01) {
        run.skippedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'skipped',
          reason: `Below $${bounds.minWithdrawalUsd} USD minimum.`,
        });
        continue;
      }

      if (dryRun) {
        run.submittedCount += 1;
        run.totalAmountUsd = roundCurrency2(run.totalAmountUsd + payoutUsd);
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'dry_run',
          reason: `Would submit $${payoutUsd.toFixed(2)} USD via ${method.channel.toUpperCase()} (${method.maskedDestination}).`,
        });
        continue;
      }

      const idempotencyKey = `auto_monthly_${uid}_${cycleKey}`;
      const channelDetails: WithdrawalChannelDetails | undefined = method.channelDetails;
      const created = createCreatorWithdrawalRequest({
        uid,
        handle,
        amountKes: payoutKes,
        channel: method.channel as WithdrawalChannel,
        destination: method.destination,
        channelDetails,
        clientRequestId: idempotencyKey,
        ageVerifiedConfirmed: kyc.ageVerified,
        providerMode: method.channel === 'paypal' ? 'paypal_payout' : 'paystack_transfer',
        skipCooldownCheck: true,
      });

      if (!created.ok || !created.receipt) {
        run.failedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'failed',
          reason: created.error || 'Could not reserve funds for monthly payout.',
        });
        continue;
      }

      if (created.duplicate) {
        run.skippedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'skipped',
          reference: created.receipt.reference,
          reason: `Duplicate idempotency key for cycle ${cycleKey}.`,
        });
        continue;
      }

      const receipt = created.receipt;
      // Leave held for admin review if fraud/high-value flags were triggered.
      if (receipt.status === 'under_review') {
        run.submittedCount += 1;
        run.totalAmountUsd = roundCurrency2(run.totalAmountUsd + payoutUsd);
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'queued',
          reference: receipt.reference,
          reason: 'Flagged for compliance review before provider disbursement.',
        });
        continue;
      }

      const railEnabled =
        method.channel === 'paypal'
          ? params.deps.paypalPayoutsEnabled
          : params.deps.paystackTransfersEnabled;

      if (!railEnabled) {
        run.submittedCount += 1;
        run.totalAmountUsd = roundCurrency2(run.totalAmountUsd + payoutUsd);
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'queued',
          reference: receipt.reference,
          reason: `Queued pending ${method.channel.toUpperCase()} payout rail enablement.`,
        });
        continue;
      }

      try {
        const netKes = receipt.netAmountKes > 0 ? receipt.netAmountKes : receipt.amountKes;
        const netUsd = roundCurrency2(netKes / bounds.kesPerUsd);
        const dispatch =
          method.channel === 'paypal'
            ? await params.deps.dispatchPayPalPayout({
                reference: receipt.reference,
                recipientEmail: method.destination,
                netKes,
                amountUsd: netUsd,
                kesPerUsd: bounds.kesPerUsd,
                note: `Vybe Connect monthly creator payout (${cycleKey}) · ${receipt.reference}`,
              })
            : await params.deps.dispatchPaystackTransfer({
                reference: receipt.reference,
                channel: method.channel === 'bank' ? 'bank' : 'mpesa',
                destination: method.destination,
                accountName: channelDetails?.accountName || kyc.legalName || handle,
                bankCode: channelDetails?.bankCode,
                netKes,
                reason: `Vybe Connect monthly creator payout (${cycleKey}) · ${receipt.reference}`,
              });

        if (dispatch.ok && dispatch.providerReference) {
          // Never mark completed here — only 'processing' until verified webhook/reconcile confirms settlement.
          transitionWithdrawalStatus({
            idOrRef: receipt.reference,
            nextStatus: 'processing',
            actorUid: params.actorUid || 'system_scheduler',
            actorRole: 'system',
            providerReference: dispatch.providerReference,
            providerStatus: dispatch.providerStatus || 'submitted',
            verifiedProviderConfirmation: false,
            note: `Monthly auto-payout (${cycleKey}) submitted to ${method.channel.toUpperCase()} provider.`,
          });
          run.submittedCount += 1;
          run.totalAmountUsd = roundCurrency2(run.totalAmountUsd + payoutUsd);
          run.details!.push({
            uid,
            handle,
            channel: method.channel,
            amountUsd: payoutUsd,
            amountKes: payoutKes,
            action: 'submitted',
            reference: receipt.reference,
            reason: `Submitted (${dispatch.providerStatus || 'processing'})`,
          });
        } else {
          // Automatically refund reserved funds back to available creator earnings on failed dispatch.
          transitionWithdrawalStatus({
            idOrRef: receipt.reference,
            nextStatus: 'failed',
            actorUid: params.actorUid || 'system_scheduler',
            actorRole: 'system',
            failureReason: dispatch.error || 'Provider payout dispatch failed.',
            note: `Monthly auto-payout (${cycleKey}) failed; funds returned to available creator earnings for retry.`,
          });
          run.failedCount += 1;
          run.details!.push({
            uid,
            handle,
            channel: method.channel,
            amountUsd: payoutUsd,
            amountKes: payoutKes,
            action: 'failed',
            reference: receipt.reference,
            reason: dispatch.error || 'Provider dispatch failed; funds returned to available balance.',
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected payout provider error.';
        transitionWithdrawalStatus({
          idOrRef: receipt.reference,
          nextStatus: 'failed',
          actorUid: params.actorUid || 'system_scheduler',
          actorRole: 'system',
          failureReason: msg,
          note: `Monthly auto-payout (${cycleKey}) errored; funds returned to available creator earnings for retry.`,
        });
        run.failedCount += 1;
        run.details!.push({
          uid,
          handle,
          channel: method.channel,
          amountUsd: payoutUsd,
          amountKes: payoutKes,
          action: 'failed',
          reference: receipt.reference,
          reason: msg,
        });
      }
    }

    run.status = run.failedCount > 0 ? 'completed_with_errors' : 'completed';
    run.completedAt = new Date().toISOString();
    recordPayoutScheduleRun(run);
    return { ok: true, run };
  } catch (err) {
    run.status = 'failed';
    run.errorMessage = err instanceof Error ? err.message : 'Monthly payout cycle failed unexpectedly.';
    run.completedAt = new Date().toISOString();
    recordPayoutScheduleRun(run);
    return { ok: false, skippedReason: run.errorMessage, run };
  } finally {
    isMonthlyCycleRunning = false;
  }
}

export { getMonthCycleKey, getNextMonthlyPayoutDate };
