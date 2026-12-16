import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Error monitoring only when a DSN is configured; loaded lazily so it adds nothing otherwise.
const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
if (sentryDsn) {
  import("@sentry/react")
    .then((Sentry) =>
      Sentry.init({
        dsn: sentryDsn,
        environment: import.meta.env.MODE,
        sendDefaultPii: false,
        tracesSampleRate: 0,
      })
    )
    .catch(() => {});
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
