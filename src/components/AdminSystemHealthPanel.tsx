import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Video,
  Wifi,
  Wrench,
} from 'lucide-react';
import { buildDiagnosticReport, runSafeSelfRepair } from '../lib/selfHealing';

type HealthLevel = 'healthy' | 'degraded' | 'attention';

interface ServiceHealthCard {
  id: string;
  label: string;
  status: HealthLevel;
  detail?: string;
}

interface DiagnosticsIssueRow {
  fingerprint: string;
  category: string;
  severity: string;
  component: string;
  message: string;
  occurrenceCount: number;
  recoveryAttempts: number;
  recoverySuccesses: number;
  recoveryFailures: number;
  status: string;
  lastRecoveryAction: string;
  recommendedFix: string;
  source: string;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt?: string | null;
}

interface DiagnosticsOverviewPayload {
  generatedAt: string;
  overallStatus: HealthLevel;
  services: ServiceHealthCard[];
  summary: {
    totalIssues: number;
    openIssues: number;
    regressedIssues: number;
    criticalOpen: number;
    totalOccurrences: number;
    recoveryAttempts: number;
    recoverySuccesses: number;
    recoverySuccessRate: number;
  };
  performance: {
    uptimeSec: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    wsConnectedClients: number;
  };
  topComponents: Array<{ component: string; count: number }>;
  recurringIssues: DiagnosticsIssueRow[];
  issues: DiagnosticsIssueRow[];
  protectionPolicy: {
    autoSourceCodeEdits: boolean;
    autoFinancialDataEdits: boolean;
    autoUserContentEdits: boolean;
    autoRulesEdits: boolean;
    requiresBranchAndPrForFixes: boolean;
  };
}

function statusPillClass(status: HealthLevel | string): string {
  if (status === 'healthy' || status === 'resolved') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  }
  if (status === 'degraded' || status === 'recovering') {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }
  return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
}

function formatUptime(uptimeSec: number): string {
  const sec = Math.max(0, Math.floor(uptimeSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec % 60}s`;
  return `${sec}s`;
}

function serviceIcon(id: string) {
  if (id === 'api') return <Database className="w-4 h-4 text-vybeCyan" />;
  if (id === 'firebase') return <ShieldCheck className="w-4 h-4 text-amber-300" />;
  if (id === 'websocket') return <Wifi className="w-4 h-4 text-emerald-300" />;
  if (id === 'video') return <Video className="w-4 h-4 text-vybePink" />;
  if (id === 'uploads') return <Upload className="w-4 h-4 text-vybePurple" />;
  return <Cpu className="w-4 h-4 text-vybeCyan" />;
}

export function AdminSystemHealthPanel({
  getAuthToken,
}: {
  getAuthToken?: () => Promise<string | null>;
}) {
  const [data, setData] = useState<DiagnosticsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localReport, setLocalReport] = useState(() => buildDiagnosticReport());

  const loadOverview = useCallback(async () => {
    setLocalReport(buildDiagnosticReport());
    if (!getAuthToken) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      if (!token) {
        setError('Admin session token unavailable. Please sign in again.');
        return;
      }
      const res = await fetch('/api/admin/diagnostics/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError(
          res.status === 403
            ? 'Verified administrator access required to view system health.'
            : 'Could not load system health diagnostics.'
        );
        return;
      }
      const payload = (await res.json()) as DiagnosticsOverviewPayload;
      setData(payload);
    } catch {
      setError('Network error while loading system health diagnostics.');
    } finally {
      setLoading(false);
    }
  }, [getAuthToken]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleResolveIssue = async (fingerprint: string) => {
    if (!getAuthToken) return;
    setBusyKey(`resolve:${fingerprint}`);
    setNotice(null);
    setError(null);
    try {
      const token = await getAuthToken();
      if (!token) return;
      const res = await fetch(
        `/api/admin/diagnostics/issues/${encodeURIComponent(fingerprint)}/resolve`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setError('Could not mark diagnostic issue as resolved.');
        return;
      }
      setNotice('Diagnostic issue marked resolved. If it recurs, it will be flagged as regressed.');
      await loadOverview();
    } catch {
      setError('Network error while updating issue status.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunSafeMaintenance = async () => {
    if (!getAuthToken) return;
    setBusyKey('maintenance');
    setNotice(null);
    setError(null);
    try {
      const clientRepair = runSafeSelfRepair();
      const token = await getAuthToken();
      if (!token) return;
      const res = await fetch('/api/admin/diagnostics/safe-repair', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        prunedResolvedIssues?: number;
        walCheckpointExecuted?: boolean;
        protectedAssetsUntouched?: boolean;
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Safe maintenance failed to complete.');
        return;
      }
      setNotice(
        `Safe maintenance completed: cleared temp caches, reset circuit breakers (${clientRepair.cleanupHooksRun} cleanup hooks), pruned ${payload.prunedResolvedIssues ?? 0} old resolved records, SQLite WAL checkpoint ${payload.walCheckpointExecuted ? 'ok' : 'skipped'}. Protected assets untouched.`
      );
      await loadOverview();
    } catch {
      setError('Network error running safe maintenance.');
    } finally {
      setBusyKey(null);
    }
  };

  const overall = data?.overallStatus ?? localReport.overallStatus;
  const openCount = data?.summary.openIssues ?? localReport.openIssues;
  const regressedCount = data?.summary.regressedIssues ?? localReport.regressedIssues;
  const recoveryRate = data?.summary.recoverySuccessRate ?? localReport.recoverySuccessRate;
  const issues = data?.issues ?? [];

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-card border border-white/10 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="w-5 h-5 text-vybeCyan" />
            <h2 className="font-display font-extrabold text-base text-white">
              Self-Healing &amp; System Health
            </h2>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border uppercase ${statusPillClass(
                overall
              )}`}
            >
              {overall}
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            Secret-scrubbed runtime diagnostics, bounded recovery tracking, and safe maintenance controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunSafeMaintenance()}
            disabled={busyKey === 'maintenance' || !getAuthToken}
            className="px-3.5 py-2 rounded-xl bg-vybePurple hover:bg-vybePurple/90 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>{busyKey === 'maintenance' ? 'Running…' : 'Run Safe Maintenance'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-card border border-white/10 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-zinc-400">Open Issues</div>
          <div className="mt-1 text-2xl font-display font-extrabold text-white">{openCount}</div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {data?.summary.totalOccurrences ?? localReport.totalOccurrences} total events
          </div>
        </div>
        <div className="bg-card border border-white/10 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-zinc-400">Regressed</div>
          <div
            className={`mt-1 text-2xl font-display font-extrabold ${
              regressedCount > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {regressedCount}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">Returned after resolve</div>
        </div>
        <div className="bg-card border border-white/10 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-zinc-400">Recovery Rate</div>
          <div className="mt-1 text-2xl font-display font-extrabold text-vybeCyan">
            {recoveryRate}%
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {data?.summary.recoverySuccesses ?? localReport.recoverySuccesses} /{' '}
            {data?.summary.recoveryAttempts ?? localReport.recoveryAttempts} recovered
          </div>
        </div>
        <div className="bg-card border border-white/10 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-zinc-400">Server Runtime</div>
          <div className="mt-1 text-2xl font-display font-extrabold text-white">
            {data ? formatUptime(data.performance.uptimeSec) : 'Local'}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {data
              ? `Heap ${data.performance.heapUsedMb}/${data.performance.heapTotalMb} MB · ${data.performance.wsConnectedClients} WS`
              : `${localReport.performance.apiLatencyCount} API samples`}
          </div>
        </div>
      </div>

      {/* Service Health Cards */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.services.map((svc) => (
            <div
              key={svc.id}
              className="bg-card border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                  {serviceIcon(svc.id)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{svc.label}</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {svc.detail || (svc.status === 'healthy' ? 'Operating normally' : 'Needs attention')}
                  </div>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase shrink-0 ${statusPillClass(
                  svc.status
                )}`}
              >
                {svc.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Top Components + Protection Guarantee */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-white/10 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-vybeCyan" />
            <h3 className="text-xs font-bold text-white">Most Affected Components</h3>
          </div>
          {(data?.topComponents ?? localReport.topComponents).length === 0 ? (
            <p className="text-xs text-zinc-500">No recurring component issues recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {(data?.topComponents ?? localReport.topComponents).map((item) => (
                <div
                  key={item.component}
                  className="flex items-center justify-between text-xs bg-white/[0.03] border border-white/5 rounded-xl px-3 py-2"
                >
                  <span className="font-mono text-zinc-200 truncate">{item.component}</span>
                  <span className="font-bold text-vybeCyan shrink-0">{item.count} events</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-card border border-emerald-500/20 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-bold text-white">Protected Assets &amp; Safe-Repair Policy</h3>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            Automated recovery only performs safe runtime actions: reconnect sockets, retry temporary read failures, clear expired caches, recover video URLs, and restore boundary state.
          </p>
          <ul className="text-[11px] text-zinc-400 space-y-1 list-disc list-inside">
            <li>Never auto-modifies wallets, creator earnings, transactions, or withdrawals.</li>
            <li>Never auto-retries non-GET payment, checkout, payout, or gift mutations.</li>
            <li>Never rewrites source code, databases, user content, or Firestore security rules.</li>
            <li>Permanent code fixes require a dedicated branch, tests, and admin approval.</li>
          </ul>
        </div>
      </div>

      {/* Diagnostic Issues List */}
      <div className="bg-card border border-white/10 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-white">
            Diagnostic Issues &amp; Recommendations ({issues.length})
          </h3>
          {data?.generatedAt && (
            <span className="text-[11px] text-zinc-500">
              Updated {new Date(data.generatedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {issues.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-5 text-center space-y-1">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
            <div className="text-xs font-bold text-white">All monitored systems look clean</div>
            <div className="text-[11px] text-zinc-400">
              No server-recorded diagnostic issues are pending review.
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {issues.map((issue) => (
              <div
                key={issue.fingerprint}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${statusPillClass(
                          issue.status
                        )}`}
                      >
                        {issue.status}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 uppercase">
                        {issue.category}
                      </span>
                      <span className="text-[11px] font-bold text-white">{issue.component}</span>
                      <span className="text-[11px] text-zinc-500">
                        ×{issue.occurrenceCount} · {issue.severity}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-200 break-words">{issue.message}</p>
                  </div>
                  {issue.status !== 'resolved' && (
                    <button
                      type="button"
                      disabled={busyKey === `resolve:${issue.fingerprint}`}
                      onClick={() => void handleResolveIssue(issue.fingerprint)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {busyKey === `resolve:${issue.fingerprint}` ? 'Saving…' : 'Mark Resolved'}
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-zinc-400 bg-black/25 rounded-lg px-2.5 py-2 border border-white/5">
                  <span className="font-semibold text-vybeCyan">Recommended fix: </span>
                  {issue.recommendedFix}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-500">
                  <span>
                    Recovery: {issue.recoverySuccesses}/{issue.recoveryAttempts} succeeded · last:{' '}
                    {issue.lastRecoveryAction || 'recorded'}
                  </span>
                  <span>Last seen {new Date(issue.lastSeenAt).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
