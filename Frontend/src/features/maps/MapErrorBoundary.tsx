import { Component, type ReactNode } from "react";

export class MapErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="status" className="p-4 text-sm/6">
        Map unavailable. Use the location and delivery lists below. Hide and
        reopen the map to retry.
      </p>
    ) : (
      this.props.children
    );
  }
}
