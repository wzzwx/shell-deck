import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installWindowSizeSync } from "./windowSizing";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

installWindowSizeSync();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
