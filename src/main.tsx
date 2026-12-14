import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { inArtifact } from "./agent";
import { isReady, Setup } from "./components/Setup";
import { isStaticSite } from "./state/settings";
import "./styles.css";
// Themes come after the base styles so a theme can override a rule, not just a variable.
import "./themes/light.css";
import "./themes/eink.css";

/** On the static site the board opens only once Setup has an API key and a usable vault; elsewhere it opens straight away. */
function Root() {
  const needsSetup = isStaticSite && !inArtifact;
  const [ready, setReady] = useState<boolean | null>(needsSetup ? null : true);
  useEffect(() => {
    if (needsSetup) isReady().then(setReady);
  }, [needsSetup]);

  if (ready === null) return null;
  if (!ready) return <Setup onDone={() => setReady(true)} />;
  return <AppWithSetup needsSetup={needsSetup} />;
}

function AppWithSetup({ needsSetup }: { needsSetup: boolean }) {
  const [setup, setSetup] = useState(false);
  if (setup) return <Setup onDone={() => setSetup(false)} onCancel={() => setSetup(false)} />;
  return <App onOpenSetup={needsSetup ? () => setSetup(true) : undefined} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
