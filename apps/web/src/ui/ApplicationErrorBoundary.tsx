import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = Readonly<{ children: ReactNode }>;
type State = Readonly<{ failed: boolean }>;

export class ApplicationErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Sam Travels screen rendering failed", error, info.componentStack);
  }
  private recover = (): void => { window.location.reload(); };
  render() {
    if (this.state.failed) return <main className="application-startup-failure" role="alert">
      <h1>Sam Travels needs to reload</h1>
      <p>This screen could not be displayed. Your saved records remain in the local workspace.</p>
      <button type="button" onClick={this.recover}>Reload app</button>
    </main>;
    return this.props.children;
  }
}
