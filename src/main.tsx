import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
// Themes come after the base styles so a theme can override a rule, not just a variable.
import "./themes/light.css";
import "./themes/eink.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
