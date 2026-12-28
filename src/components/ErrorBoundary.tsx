import React from 'react';
import { VybeLogo } from './VybeLogo';
import { recordDiagnosticEvent, runSafeSelfRepair } from '../lib/selfHealing';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  recoveryAttempts: number;
}

const MAX_BOUNDARY_RECOVERIES = 2;

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', recoveryAttempts: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('VYBE CONNECT ErrorBoundary caught:', error, info);
    recordDiagnosticEvent({
      category: 'crash',
      severity: 'critical',
      component: 'ErrorBoundary',
      message: error.message || 'Unexpected UI render crash',
      recoveryStatus: 'detected',
      recoveryAction: 'captured_error_boundary',
    });
  }

  private handleTryRecover = () => {
    if (this.state.recoveryAttempts >= MAX_BOUNDARY_RECOVERIES) {
      window.location.reload();
      return;
    }
    const nextAttempt = this.state.recoveryAttempts + 1;
    runSafeSelfRepair();
    recordDiagnosticEvent({
      category: 'crash',
      severity: 'info',
      component: 'ErrorBoundary',
      message: `Attempting safe state recovery #${nextAttempt}`,
      recoveryStatus: 'recovered',
      recoveryAction: `boundary_reset_attempt_${nextAttempt}`,
      reportToServer: false,
    });
    this.setState({
      hasError: false,
      message: '',
      recoveryAttempts: nextAttempt,
    });
  };

  override render() {
    if (this.state.hasError) {
      const canTryRecover = this.state.recoveryAttempts < MAX_BOUNDARY_RECOVERIES;
      return (
        <div className="min-h-screen bg-[#10101B] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#1C1C2B] border border-white/15 rounded-3xl p-6 text-center space-y-4">
            <VybeLogo size="xl" rounded="xl" glow className="mx-auto" />
            <h1 className="font-display font-extrabold text-xl text-vybeCyan">
              VYBE CONNECT
            </h1>
            <p className="text-sm text-zinc-300">
              {canTryRecover
                ? 'Something interrupted this screen. You can try recovering safely or reload.'
                : 'Multiple interruptions occurred. Please reload to start a clean session.'}
            </p>
            <p className="text-xs text-zinc-500 break-words">{this.state.message}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {canTryRecover && (
                <button
                  type="button"
                  onClick={this.handleTryRecover}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs cursor-pointer"
                >
                  Try Recover
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-5 py-2.5 min-h-[44px] rounded-xl vybe-gradient-bg text-white font-bold text-xs cursor-pointer"
              >
                Reload Application
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
