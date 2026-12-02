import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : 'Unexpected interface error',
    };
  }

  public componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[JEE JARVIS ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      localStorage.removeItem('jarvis_session_id');
    } catch {
      // ignore
    }
    window.location.reload();
  };

  public render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] w-full bg-[#05070c] text-slate-100 flex items-center justify-center p-6 font-sans">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#090d17] p-6 space-y-4 shadow-2xl text-center">
          <div className="mx-auto h-11 w-11 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-white">JEE JARVIS recovered from a display error</h1>
            <p className="text-xs text-slate-400 break-words">
              {this.state.errorMessage || 'A temporary rendering issue occurred.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload Assistant
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-300 text-xs font-medium transition-colors"
            >
              New Session & Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
