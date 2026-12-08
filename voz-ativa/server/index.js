import { createServer } from 'node:http';
import { buildConfig } from './config.js';
import { createApp } from './app.js';

const cfg = buildConfig();
const app = createApp(cfg);
const server = createServer(app.listener);

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 50;

server.listen(cfg.port, cfg.host, () => {
  console.log(`Voz Ativa no ar em http://${cfg.host}:${cfg.port} (${cfg.isProd ? 'produção' : 'desenvolvimento'})`);
  if (!cfg.managementCode) console.warn('Aviso: VOZ_CODIGO_GESTAO não definido — cadastro de gestão desativado.');
});

function shutdown() {
  console.log('Encerrando…');
  server.close(() => { app.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
