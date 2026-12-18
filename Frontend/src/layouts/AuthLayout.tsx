import type { ReactNode } from "react";
import { Brand } from "../components/shared/Brand";
import { PageEntrance } from "../components/shared/PageEntrance";

export default function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main
      className="grid min-h-svh lg:grid-cols-[43%_minmax(0,1fr)]"
      id="main-content"
    >
      <aside
        className="hidden flex-col bg-primary px-8 py-8 text-primary-foreground lg:flex xl:px-12"
        aria-label="About WarmBridge"
      >
        <Brand light />
        <div className="my-auto max-w-[400px] py-12">
          <p className="text-xs/4.5 text-sidebar-muted">
            A shared purpose. A warmer winter.
          </p>
          <h2 className="mt-6 text-5xl/14 font-semibold tracking-tight">
            Bring warmth
            <br />
            where it’s
            <br />
            <span className="text-accent">needed most.</span>
          </h2>
          <p className="mt-6 max-w-xs text-sm/5.5 text-sidebar-muted">
            Connecting people, winter essentials, and the communities that need
            them.
          </p>
          <div className="mt-8 h-0.5 w-10 bg-accent" aria-hidden="true" />
        </div>
        <p className="text-xs/4.5 text-sidebar-muted">
          Care in every contribution.
        </p>
      </aside>
      <section
        className="flex min-h-svh flex-col items-center bg-card px-4 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] sm:px-6 lg:px-12 lg:py-8"
        aria-labelledby="auth-title"
      >
        <div className="mb-8 w-full max-w-[400px] lg:hidden">
          <Brand />
        </div>
        <PageEntrance className="my-auto w-full max-w-[400px] py-6 lg:py-12">
          <p className="mb-2 text-xs/4.5 font-medium text-muted-foreground">
            Welcome to WarmBridge
          </p>
          <h1
            className="text-2xl/8 font-semibold lg:text-[30px]/[38px]"
            id="auth-title"
          >
            {title}
          </h1>
          <p className="mt-2 text-base/6 text-muted-foreground lg:text-sm/5.5">
            {description}
          </p>
          {children}
        </PageEntrance>
        <footer className="mt-8 max-w-[400px] text-center text-xs/4.5 text-muted-foreground">
          WarmBridge{" "}
          <span className="mx-1" aria-hidden="true">
            ·
          </span>{" "}
          Connecting warmth with those who need it most.
        </footer>
      </section>
    </main>
  );
}
