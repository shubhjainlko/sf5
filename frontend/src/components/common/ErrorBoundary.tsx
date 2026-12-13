import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackDescription?: string;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Route- and panel-level React ErrorBoundary with retry recovery.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { hasError: false, error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  public override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error("[OrbitGuard] ErrorBoundary caught:", error, info.componentStack);
    }
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      const title = this.props.fallbackTitle ?? "View Encountered an Error";
      const description =
        this.props.fallbackDescription ??
        "This panel failed to render cleanly. Your audit trail and backend state are unaffected.";

      return (
        <div
          role="alert"
          className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-2xl border border-[#E5533D]/50 bg-surface p-8 text-center"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E5533D]/15 text-[#B91C1C] dark:text-[#F87171]">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
          <p className="max-w-md text-sm text-secondary">{description}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="mt-1 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-ink transition hover:border-accentCyan/60"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry View</span>
          </button>
          {import.meta.env.DEV && this.state.error && (
            <pre className="mt-2 max-h-24 max-w-lg overflow-auto rounded-lg border border-subtle bg-elevated p-2.5 text-left font-mono text-xs text-[#B91C1C] dark:text-[#F87171]">
              {this.state.error.message}
            </pre>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
