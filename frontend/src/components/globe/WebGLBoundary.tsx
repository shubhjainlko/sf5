import { Component, type ErrorInfo, type ReactNode } from "react";

interface WebGLBoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
}

interface WebGLBoundaryState {
  hasError: boolean;
}

/**
 * Error boundary isolating optional React Three Fiber WebGL scenes so any
 * GPU/driver context loss gracefully renders the static 2D fallback SVG.
 */
export class WebGLBoundary extends Component<WebGLBoundaryProps, WebGLBoundaryState> {
  public override state: WebGLBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): WebGLBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Graceful fallback handled by state
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}
