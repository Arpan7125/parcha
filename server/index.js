import 'dotenv/config';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { openInMemory, openPostgres } from './db.js';

const config = readConfig();
// The demo never touches a real database, even when one is set.
const db = config.DEMO_MODE ? await openInMemory() : await openPostgres(config.DATABASE_URL);
const { app, stop } = createApp({ db, demo: config.DEMO_MODE, trustProxyHops: config.TRUST_PROXY_HOPS });
const server = app.listen(config.PORT, () => console.log(`Parcha is on http://localhost:${config.PORT}${config.DEMO_MODE ? ' (demo)' : ''}`));

let stopping = false;
server.prependListener('request', (req, res) => { if (stopping) res.setHeader('connection', 'close'); });

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    stopping = true;
    server.close(async () => {
      await stop();
      await db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
    // Proxies keep connections open. Give running requests a moment, then go.
    setTimeout(() => server.closeAllConnections(), 8000).unref();
  });
}
