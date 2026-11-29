// StageSync entry point. Kept tiny on purpose: all wiring lives in libs/app.js.
import { createServer } from './libs/app.js';
import { config } from './libs/config.js';
import { logger } from './libs/logger.js';
import { flushAll } from './functions/roomHub.js';

const { httpServer } = await createServer();
httpServer.listen(config.port, config.host, () => {
  logger.info(`StageSync listening on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  logger.info(`Public URL: ${config.publicUrl}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    logger.info(`${sig} received, shutting down`);
    flushAll(); // pending live state (program slide, held edits) is written before we exit
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
