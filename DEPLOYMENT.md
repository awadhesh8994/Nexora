# Deploying ConnectSphere for real users

## 1. What runs where

| Piece | Recommended | Notes |
|---|---|---|
| Frontend | Static hosting / CDN (Vercel, Netlify, Cloudflare Pages) or the provided nginx image | Must proxy `/api`, `/socket.io`, `/uploads` to the API on the **same domain** (simplest, cookie-friendly) |
| API + realtime | 2+ Node 22 instances (Render, Railway, Fly.io, ECS, Kubernetes) | Stateless. Needs WebSocket support. Health: `GET /api/health`, readiness: `GET /api/ready` |
| Database | MongoDB Atlas (M10+ replica set) | Turn on backups, IP allow-list, a dedicated DB user |
| Redis | Managed Redis (Upstash, ElastiCache, Redis Cloud) | **Required once you run more than one API instance** |
| Files | S3 / Cloudflare R2 / DigitalOcean Spaces + CDN | Local disk only works for a single instance |
| Email | Resend / SES / SendGrid via SMTP | Without it, links are only printed to logs |

## 2. Production checklist

1. `NODE_ENV=production`, strong random `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` (the server refuses to start with defaults).
2. Serve everything over **HTTPS**. Keep `COOKIE_SECURE` unset (secure cookies on).
3. `CLIENT_URL` = your public frontend URL (comma-separate several origins if needed).
4. `TRUST_PROXY` = number of proxies in front of Node (1 for a single load balancer) so rate limits see real client IPs.
5. `REDIS_URL` set (shared presence, shared rate limits, Socket.IO adapter, BullMQ email queue).
6. `S3_*` set for file storage and `S3_PUBLIC_URL` pointing at the bucket/CDN. Make the bucket public-read for the `uploads/` prefix only, or serve through a CDN.
7. SMTP credentials set; verify the sender domain (SPF/DKIM) or mail lands in spam.
8. MongoDB: create indexes once with a single instance before scaling (Mongoose builds them on first start), enable backups.
9. Set up uptime monitoring on `/api/ready`, log shipping (stdout), and error tracking (e.g. Sentry) if you need it.

## 3. Scaling model

* The API is **stateless**: JWT access tokens, refresh sessions in MongoDB, realtime state in Redis.
* Socket.IO uses the Redis adapter, so a message sent through instance A reaches users connected to instance B. The browser client uses WebSocket-only transport, so **no sticky sessions** are required.
* Rate limits and presence are shared through Redis.
* Add instances behind any load balancer that supports WebSockets (idle timeout >= 60 s; nginx config included in `client/nginx.conf`).
* Docker demo: `docker compose up -d --scale server=3 && docker compose restart client`.
* Mongo is the write bottleneck. Scale vertically first (bigger Atlas tier), then shard `messages` by `workspace` if a single workspace set grows beyond what one primary can write.

### Measured on a single shared CPU core (generator + server + MongoDB all on one core)

| Test | Result |
|---|---|
| 1,000 concurrent sockets, 20 channels, ~100 msg/s | 0 failures, ~9,900 deliveries/s, ack p50 33 ms, p95 1.3 s, server RSS 219 MB |
| 2 API instances + Redis | cross-instance delivery, typing, presence and shared rate limits verified (`npm run test:multi`) |

A real server with dedicated cores will do far better. **Run `npm run loadtest` against your own staging environment** (see `server/scripts/loadtest.mjs`) before launch to size instances for your expected users.

## 4. Operations

* **Zero-downtime deploys:** rolling restart; the server handles `SIGTERM` (closes sockets, drains, disconnects). Clients reconnect automatically and refetch missed messages.
* **Backups:** Atlas continuous backup. Uploaded files live in your bucket (enable versioning).
* **Secrets rotation:** rotating `JWT_REFRESH_SECRET` signs everyone out; rotating `JWT_ACCESS_SECRET` forces a silent refresh.
* **Abuse controls:** per-IP API limit, per-account login limit, upload limit, per-socket message limit (all env-tunable).
* **Data requests:** users can delete their own account in Profile; messages remain attributed to "Deleted user".

## 5. Known limits (be aware before launch)

* No 2FA / SSO / SAML yet. No virus scanning of uploads. Email verification is encouraged but not enforced.
* The message list is paged (40 at a time) but not DOM-virtualised; extremely long scroll sessions use more browser memory.
* If an API instance crashes hard, users on it show as online until their Redis heartbeat expires (about 90 s). Bootstrap data corrects itself; live "offline" events for that case are not pushed.
* Notifications cover mentions (and desktop alerts for DMs). There is no email digest or mobile push.
* Search is word-based (MongoDB text index) with a recent-history partial-match fallback. For very large archives or typo-tolerant search, add Atlas Search / OpenSearch.
* Not included: voice/video calls, end-to-end encryption, scheduled messages, bookmarks, bots/webhooks.
