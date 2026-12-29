import './styles.css';
import { StudioApp } from './ui/app';
import { UI } from './ui/strings';

declare global {
  interface Window {
    /** Live app instance for debugging, end-to-end tests, and the agent client. */
    interdimensionalStudio?: StudioApp;
  }
}

if (window.self !== window.top) {
  document.documentElement.classList.add('is-embedded');
}

const container = document.querySelector<HTMLDivElement>('#app');
if (!container) throw new Error(UI.errors.missingMount);

const app = new StudioApp(container);
window.interdimensionalStudio = app;
void app.init().catch((error: unknown) => {
  console.error(UI.errors.initFailed, error);
});

// The local agent bridge only exists during `vite dev`; connect the page to it
// so interactive browsers and CLI/agent clients share one live studio instance.
if (import.meta.env.DEV) {
  const { AgentClient } = await import('./bridge/agentClient');
  const client = new AgentClient(app);
  client.start();
  import.meta.hot?.dispose(() => client.stop());
}
