const MODEL_LABEL = "Opus 5.6";
import './ui/style.css';
import { App } from './app';

const app = new App(document.getElementById('app') as HTMLElement, MODEL_LABEL);
app.start().catch((e) => {
  console.error(e);
});
