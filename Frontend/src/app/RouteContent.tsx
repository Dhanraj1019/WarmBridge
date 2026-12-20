import { Component, Suspense, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <main className="mx-auto max-w-lg space-y-4 px-4 py-12" role="alert">
          <h1 className="text-2xl font-semibold">
            This page could not be loaded
          </h1>
          <p>
            Check your connection and reload. A recent update may require a
            fresh page.
          </p>
          <button
            className="min-h-11 underline"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
          <a
            className="ml-4 inline-flex min-h-11 items-center underline"
            href="/"
          >
            Return home
          </a>
        </main>
      );
    return this.props.children;
  }
}

export function RouteContent({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <RouteErrorBoundary key={pathname}>
      <Suspense
        fallback={
          <main className="p-6" role="status">
            Loading page...
          </main>
        }
      >
        {children}
      </Suspense>
    </RouteErrorBoundary>
  );
}
