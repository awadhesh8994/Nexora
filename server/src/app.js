import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import mongoose from 'mongoose';
import cookieParser from 'cookie-parser';
import { limiter } from './utils/rateLimit.js';
import { env } from './config/env.js';
import { redis } from './config/redis.js';
import { errorHandler, notFoundHandler } from './middlewares/error.js';
import authRoutes from './modules/auth/auth.routes.js';
import workspaceRoutes from './modules/workspaces/workspace.routes.js';
import channelRoutes from './modules/channels/channel.routes.js';
import conversationRoutes from './modules/conversations/conversation.routes.js';
import messageRoutes from './modules/messages/message.routes.js';
import notificationRoutes from './modules/notifications/notification.routes.js';
import uploadRoutes, { UPLOAD_DIR } from './modules/attachments/upload.routes.js';
import searchRoutes from './modules/search/search.routes.js';

const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/;

export function createApp() {
  const app = express();
  app.set('trust proxy', /^\d+$/.test(env.trustProxy) ? Number(env.trustProxy) : env.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(morgan(env.isProd ? 'combined' : 'dev', { skip: (req) => req.url.startsWith('/api/health') || req.url.startsWith('/api/ready') }));

  // Liveness: process is up. Readiness: dependencies are reachable (use this for load balancers).
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/ready', async (_req, res) => {
    try {
      if (mongoose.connection.readyState !== 1) throw new Error('mongo');
      if (redis) await redis.ping();
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/uploads', express.static(UPLOAD_DIR, {
    maxAge: '30d', immutable: true, index: false, dotfiles: 'deny',
    setHeaders: (res, file) => { if (!IMAGE_EXT.test(file)) res.setHeader('Content-Disposition', 'attachment'); },
  }));

  const api = express.Router();
  api.use(limiter({ windowMs: 60_000, limit: env.apiRateLimit, message: 'Too many requests. Slow down a little.' }));
  api.use('/auth', authRoutes);
  api.use(workspaceRoutes);
  api.use(channelRoutes);
  api.use(conversationRoutes);
  api.use(messageRoutes);
  api.use(notificationRoutes);
  api.use(uploadRoutes);
  api.use(searchRoutes);
  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
