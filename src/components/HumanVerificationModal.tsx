import React, { useState } from 'react';
import { RefreshCw, ShieldCheck, X } from 'lucide-react';
import { getVybeDeviceId } from '../utils/deviceId';

export interface HumanChallengeData {
  id: string;
  kind: string;
  prompt: string;
  expiresAt: string;
}

interface HumanVerificationModalProps {
  open: boolean;
  challenge: HumanChallengeData | null;
  reasonMessage?: string;
  getAuthToken?: () => Promise<string | null>;
  onClose: () => void;
  onChallengeRefreshed: (challenge: HumanChallengeData) => void;
  onVerified: () => void;
}

export function HumanVerificationModal({
  open,
  challenge,
  reasonMessage,
  getAuthToken,
  onClose,
  onChallengeRefreshed,
  onVerified,
}: HumanVerificationModalProps) {
  const [answer, setAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open || !challenge) return null;

  const buildHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const devId = getVybeDeviceId();
    if (devId) headers['X-Vybe-Device-Id'] = devId;
    if (getAuthToken) {
      const token = await getAuthToken().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    setAnswer('');
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/security/challenge', {
        method: 'POST',
        headers,
      });
      const data = (await res.json()) as { challenge?: HumanChallengeData; error?: string };
      if (!res.ok || !data.challenge) {
        setError(data.error || 'Could not load a new check. Please try again.');
        return;
      }
      onChallengeRefreshed(data.challenge);
    } catch {
      setError('Network error while refreshing verification check.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!answer.trim()) {
      setError('Please enter your answer.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/security/challenge/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          challengeId: challenge.id,
          answer: answer.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Incorrect answer. Please try again.');
        return;
      }
      setAnswer('');
      onVerified();
    } catch {
      setError('Could not verify right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="human-check-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-card p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-vybeCyan/15 text-vybeCyan">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 id="human-check-title" className="text-base font-extrabold text-white">
                Human Verification Required
              </h2>
              <p className="text-xs text-zinc-400">
                Protecting Vybe Connect from automated accounts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verification"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {reasonMessage && (
          <p className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-200">
            {reasonMessage}
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="rounded-xl border border-vybeCyan/30 bg-vybeCyan/10 px-4 py-3 text-center">
            <p className="text-sm font-bold text-white">{challenge.prompt}</p>
          </div>

          <input
            type="text"
            inputMode="numeric"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Enter answer"
            className="w-full rounded-xl border border-white/15 bg-surface px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-vybeCyan focus:outline-none"
            autoFocus
          />

          {error && <p className="text-xs font-medium text-rose-400">{error}</p>}

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing || submitting}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>New question</span>
            </button>

            <button
              type="submit"
              disabled={submitting || !answer.trim()}
              className="rounded-xl bg-vybeCyan px-5 py-2 text-xs font-extrabold text-black hover:bg-cyan-300 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Verifying…' : 'Verify & continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
