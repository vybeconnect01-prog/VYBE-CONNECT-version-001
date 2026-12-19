import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';

interface AntiBotStats {
  totalAccounts: number;
  activeAccounts: number;
  suspendedAccounts: number;
  challengedAccounts: number;
  flaggedAccounts: number;
  verifiedLikes: number;
  qualifiedViews: number;
  totalViewRecords: number;
  verifiedFollows: number;
  totalComments: number;
  authenticatedComments: number;
  riskEventsLast24h: number;
}

interface FlaggedAccountRow {
  uid: string;
  handle: string;
  displayName: string;
  accountStatus: string;
  riskScore: number;
  reviewStatus: string;
  challengeRequired: boolean;
  flaggedReasons: string[];
  updatedAt: string;
}

interface BotRiskEventRow {
  id: string;
  uid?: string;
  handle?: string;
  eventType: string;
  riskDelta: number;
  severity: string;
  detail: string;
  createdAt: string;
}

interface AntiBotOverviewPayload {
  stats: AntiBotStats;
  flaggedAccounts: FlaggedAccountRow[];
  recentEvents: BotRiskEventRow[];
}

export function AdminAntiBotPanel({
  getAuthToken,
}: {
  getAuthToken?: () => Promise<string | null>;
}) {
  const [data, setData] = useState<AntiBotOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!getAuthToken) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      if (!token) return;
      const res = await fetch('/api/admin/anti-bot/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError('Could not load anti-bot integrity overview.');
        return;
      }
      const payload = (await res.json()) as AntiBotOverviewPayload;
      setData(payload);
    } catch {
      setError('Network error loading anti-bot overview.');
    } finally {
      setLoading(false);
    }
  }, [getAuthToken]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleReview = async (
    targetUid: string,
    action: 'clear' | 'challenge' | 'flag' | 'suspend' | 'restore'
  ) => {
    if (!getAuthToken) return;
    setBusyKey(`${targetUid}:${action}`);
    setNotice(null);
    setError(null);
    try {
      const token = await getAuthToken();
      if (!token) return;
      const res = await fetch('/api/admin/anti-bot/review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ targetUid, action }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        overview?: AntiBotOverviewPayload;
      };
      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Action failed. Re-verify admin session if prompted.');
        return;
      }
      if (payload.overview) {
        setData(payload.overview);
      } else {
        await loadOverview();
      }
      setNotice(`Applied "${action}" review decision.`);
    } catch {
      setError('Network error applying review action.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-vybeCyan" />
            <span>Zero-Bots &amp; Engagement Integrity</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Single suspicious signals require human verification instead of automatic bans.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-card px-3 py-2 text-xs font-bold text-zinc-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Active Accounts', value: data.stats.activeAccounts },
              { label: 'Challenged', value: data.stats.challengedAccounts },
              { label: 'Flagged for Review', value: data.stats.flaggedAccounts },
              { label: 'Suspended', value: data.stats.suspendedAccounts },
              { label: 'Verified Likes', value: data.stats.verifiedLikes },
              { label: 'Qualified Views', value: data.stats.qualifiedViews },
              { label: 'Verified Follows', value: data.stats.verifiedFollows },
              { label: 'Auth Comments', value: `${data.stats.authenticatedComments}/${data.stats.totalComments}` },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-white/10 bg-card p-3.5"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {card.label}
                </p>
                <p className="mt-1 font-display text-lg font-extrabold text-white">
                  {typeof card.value === 'number' ? card.value.toLocaleString() : card.value}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-card p-4 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <span>Flagged &amp; Challenged Accounts ({data.flaggedAccounts.length})</span>
            </h3>
            {data.flaggedAccounts.length === 0 ? (
              <p className="text-xs text-zinc-400 py-3">
                No accounts are currently flagged or challenged.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.flaggedAccounts.map((acc) => (
                  <div
                    key={acc.uid}
                    className="rounded-xl border border-white/10 bg-surface p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">
                        {acc.displayName} <span className="text-zinc-400 font-normal">{acc.handle}</span>
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Risk {acc.riskScore} · Review: <strong className="text-zinc-200">{acc.reviewStatus}</strong> · Account: <strong className="text-zinc-200">{acc.accountStatus}</strong>
                      </p>
                      {acc.flaggedReasons.length > 0 && (
                        <p className="text-[11px] text-amber-300 mt-0.5">
                          Signals: {acc.flaggedReasons.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(['clear', 'challenge', 'suspend', 'restore'] as const).map((action) => (
                        <button
                          key={action}
                          type="button"
                          disabled={busyKey === `${acc.uid}:${action}`}
                          onClick={() => void handleReview(acc.uid, action)}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold capitalize cursor-pointer disabled:opacity-50 ${
                            action === 'suspend'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35 hover:bg-rose-500/30'
                              : action === 'clear' || action === 'restore'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-200 border border-amber-500/35 hover:bg-amber-500/30'
                          }`}
                        >
                          {action}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-card p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Recent Risk Events ({data.recentEvents.length})
            </h3>
            {data.recentEvents.length === 0 ? (
              <p className="text-xs text-zinc-400 py-3">
                No suspicious bot activity recorded yet.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {data.recentEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-white/10 bg-surface px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-bold text-white">{ev.eventType}</span>
                      {ev.handle && <span className="text-zinc-400 ml-1.5">{ev.handle}</span>}
                      <p className="text-[11px] text-zinc-400 mt-0.5">{ev.detail}</p>
                    </div>
                    <div className="text-right text-[11px] text-zinc-400">
                      <span className="uppercase font-semibold text-amber-300">{ev.severity}</span>
                      <div>{new Date(ev.createdAt).toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
