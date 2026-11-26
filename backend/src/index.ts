import { buildApp } from './app.js';
import { config } from './config.js';
import { ensureDemoProject, startTaskflow } from './services/taskflow.js';

const server = buildApp().listen(config.port, '0.0.0.0', () => {
  console.log(`KaneLoop API listening on 0.0.0.0:${config.port} (${config.nodeEnv})`);
  // Start the bundled TaskFlow app and seed the demo project, so one command gives a ready demo. Set either to 'false' to opt out.
  if (process.env.AUTOSTART_TASKFLOW !== 'false') {
    void startTaskflow()
      .then(async (s) => {
        console.log(`TaskFlow ${s.running ? 'running' : 'NOT running'} at ${s.url}`);
        // A fresh hosted server should open with the demo project and its 5 flows ready, not an empty screen.
        if (process.env.SEED_DEMO !== 'false') {
          const d = await ensureDemoProject();
          console.log(`Demo project ready: ${d.project.name} with ${d.flows.length} flows`);
        }
      })
      .catch((e: Error) => console.error('TaskFlow start / seed failed:', e.message));
  }
});

// Container platforms send SIGTERM on deploy or scale-in. Stop accepting requests and let in-flight ones finish.
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    console.log(`${sig} received: shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
