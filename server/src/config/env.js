import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';
const DEV_SECRET = 'dev-only-secret-change-me';
const list = (v, fallback) => (v || fallback).split(',').map((s) => s.trim()).filter(Boolean);

export const env = {
  isProd,
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/connectsphere',
  mongoPoolSize: Number(process.env.MONGO_POOL_SIZE) || 50,
  accessSecret: process.env.JWT_ACCESS_SECRET || DEV_SECRET,
  refreshSecret: process.env.JWT_REFRESH_SECRET || DEV_SECRET + '-refresh',
  clientUrl: list(process.env.CLIENT_URL, 'http://localhost:5173')[0],
  corsOrigins: list(process.env.CLIENT_URL, 'http://localhost:5173'),
  // Secure cookies need HTTPS. Set COOKIE_SECURE=false only for plain-http demos.
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  trustProxy: process.env.TRUST_PROXY ?? '1',
  redisUrl: process.env.REDIS_URL || '',
  socketMsgBurst: Number(process.env.SOCKET_MSG_BURST) || 30, // max messages per socket per 10s
  apiRateLimit: Number(process.env.API_RATE_LIMIT) || 600, // requests per IP per minute
  mail: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'ConnectSphere <no-reply@connectsphere.local>',
  },
  // Optional S3-compatible storage (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces). Local disk if unset.
  s3: {
    bucket: process.env.S3_BUCKET || '',
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT || undefined,
    accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    publicUrl: (process.env.S3_PUBLIC_URL || '').replace(/\/$/, ''), // e.g. https://cdn.example.com
  },
};

if (isProd && (env.accessSecret === DEV_SECRET || env.refreshSecret.startsWith(DEV_SECRET))) {
  throw new Error('Set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET in production');
}
if (env.s3.bucket && !env.s3.publicUrl) throw new Error('S3_PUBLIC_URL is required when S3_BUCKET is set');
