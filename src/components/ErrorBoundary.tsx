import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected display error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--ink-primary)] p-6">
          <div className="max-w-md w-full rounded-[20px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-6 space-y-4 shadow-lg">
            <div className="text-[16px] font-semibold">Something went wrong while rendering</div>
            <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-full text-[13px] font-semibold bg-[var(--ink-primary)] text-[var(--ink-inverse)] cursor-pointer hover:opacity-90"
            >
              Reload OIC Compare
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
