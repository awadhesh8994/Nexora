import http from 'node:http';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDb } from './config/db.js';
import { redis } from './config/redis.js';
import { createApp } from './app.js';
import { initSockets } from './sockets/index.js';
import { startJobs } from './jobs/queues.js';

const app = createApp();
const server = http.createServer(app);
server.keepAliveTimeout = 65_000; // longer than typical load balancer idle timeouts
server.headersTimeout = 66_000;

await connectDb();
const io = await initSockets(server, app);
const jobs = startJobs();

server.listen(env.port, () => console.log(`[server] listening on :${env.port} (${env.isProd ? 'production' : 'development'})`));

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[server] ${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 15_000).unref(); // hard stop if something hangs
  io.close(); // closes websocket clients and the http server
  await jobs?.worker.close().catch(() => {});
  await mongoose.disconnect().catch(() => {});
  await redis?.quit().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
