import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { Provider } from "react-redux";
import { store } from "./app/store";
import { configureAuthentication } from "./lib/amplify";
import { environment } from "./lib/env";

if (environment.success) configureAuthentication();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Provider store={store}>
      {environment.success ? (
        <App />
      ) : (
        <main className="flex min-h-svh items-center justify-center px-4 py-8">
          <section className="w-full max-w-lg space-y-4 rounded-lg border border-border bg-card p-4 text-center sm:p-6">
            <h1 className="text-2xl/8 font-semibold lg:text-[30px]/[38px]">
              WarmBridge setup
            </h1>
            <p className="text-muted-foreground">
              Add the public API URL, Cognito User Pool ID, and App Client ID to{" "}
              <code>.env.local</code>, then restart the development server.
            </p>
            <p className="text-muted-foreground">
              See <code>.env.example</code> and the frontend README for the
              required settings.
            </p>
          </section>
        </main>
      )}
    </Provider>
  </StrictMode>,
);
