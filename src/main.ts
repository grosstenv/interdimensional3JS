import './styles.css';
import { StudioApp } from './ui/app';

declare global {
  interface Window {
    /** Live app instance for debugging, end-to-end tests, and the agent client. */
    interdimensionalStudio?: StudioApp;
  }
}

const container = document.querySelector<HTMLDivElement>('#app');
if (!container) throw new Error('Missing #app mount point.');

const app = new StudioApp(container);
window.interdimensionalStudio = app;
void app.init().catch((error: unknown) => {
  console.error('Failed to initialize the studio:', error);
});
