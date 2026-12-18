import { useEffect } from "react";
import { BrowserRouter } from "react-router-dom";
import { AppRoutes } from "./app/router";
import { useAppDispatch } from "./app/hooks";
import { restoreSession, watchAuthentication } from "./features/auth/session";

export default function App() {
  const dispatch = useAppDispatch();
  useEffect(() => {
    const stop = watchAuthentication(dispatch);
    void dispatch(restoreSession());
    return stop;
  }, [dispatch]);
  return (
    <BrowserRouter>
      <a
        className="fixed top-3 left-4 z-50 -translate-y-24 rounded-md border border-border bg-card px-4 py-3 text-foreground focus:translate-y-0"
        href="#main-content"
      >
        Skip to content
      </a>
      <AppRoutes />
    </BrowserRouter>
  );
}
