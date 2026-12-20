/** Isolated public route verification; no credentials or live API requests. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { AppRoutes } from "../../src/app/router";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import "../../src/index.css";
store.dispatch(sessionActions.forget({}));
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MemoryRouter>
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
