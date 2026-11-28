import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/globals.css";

function Startup() {
  useEffect(() => {
    window.miraStartup?.ready();
  }, []);
  return <App />;
}

createRoot(document.getElementById("root"), {
  onUncaughtError(error) {
    const message = error?.message || String(error);
    console.error(error);
    window.miraStartup?.fail(message);
  },
}).render(
  <React.StrictMode>
    <Startup />
  </React.StrictMode>
);
