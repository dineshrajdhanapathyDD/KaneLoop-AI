import { buildApp } from './app.js';
import { config } from './config.js';
import { startTaskflow } from './services/taskflow.js';

buildApp().listen(config.port, () => {
  console.log(`KaneLoop API listening on http://localhost:${config.port}`);
  // Container use: start the bundled TaskFlow app too, since it shares this process's filesystem.
  if (process.env.AUTOSTART_TASKFLOW === 'true') {
    void startTaskflow().then((s) => console.log(`TaskFlow ${s.running ? 'running' : 'NOT running'} at ${s.url}`));
  }
});
