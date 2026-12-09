import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  details: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let parsedMessage = error.message;
    let parsedDetails: string | null = null;
    try {
      const json = JSON.parse(error.message);
      if (json && typeof json === 'object' && 'error' in json) {
        parsedMessage = `${json.error} (${json.operationType || 'operation'} on ${json.path || 'unknown path'})`;
        parsedDetails = JSON.stringify(json, null, 2);
      }
    } catch {
      // Plain error message
    }
    return {
      hasError: true,
      message: parsedMessage || 'An unexpected error occurred.',
      details: parsedDetails,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-500/10 text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-slate-100">
                  Something went wrong
                </h2>
                <p className="mt-1 text-sm text-slate-300 break-words">
                  {this.state.message}
                </p>
              </div>
            </div>

            {this.state.details && (
              <pre className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-400 overflow-x-auto max-h-60">
                {this.state.details}
              </pre>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                Reload Panel
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
