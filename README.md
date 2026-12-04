# ConnectSphere

Real-time team collaboration (Slack-style) on the MERN stack with Socket.IO. Dark UI, workspaces, channels, DMs, threads, reactions, files, search, presence, notifications and an admin dashboard. Built to run as several stateless instances behind a load balancer (see `DEPLOYMENT.md`).

## Run it locally

Requirements: Node 20+, MongoDB (local, Docker, or Atlas). Redis is optional locally.

```bash
docker run -d --name cs-mongo -p 27017:27017 mongo:7     # skip if you already have MongoDB
npm run install:all
npm run seed                 # demo data (alex@demo.com / sarah@demo.com / john@demo.com / priya@demo.com, password Password123)
npm run dev:server           # terminal 1 -> http://localhost:5000
npm run dev:client           # terminal 2 -> http://localhost:5173
```
`server/.env` is pre-filled for development. Without SMTP settings, verification / reset / invite emails are printed in the server console.

## Run everything in Docker

```bash
# create a .env file next to docker-compose.yml:
#   JWT_ACCESS_SECRET=<long random string>
#   JWT_REFRESH_SECRET=<another long random string>
docker compose up --build            # app on http://localhost:8080 (MongoDB + Redis included)
docker compose exec server node src/seed.js     # optional demo data
docker compose up -d --scale server=3 && docker compose restart client   # three API instances
```
Behind HTTPS set `COOKIE_SECURE=true` and `CLIENT_URL=https://your-domain`.

## Features

| Area | What you get |
|---|---|
| Auth | Register, login, logout, email verification, forgot/reset password, change password, delete account, 15-min JWT access + rotating httpOnly refresh cookie with reuse detection, sessions list with remote sign-out |
| Workspaces | Create, invite by link/code/email, join/leave, owner/admin/member roles, rename, transfer ownership, delete |
| Channels | Public/private, topic/description, browse and join, add/remove members, pinned messages, delete, mute |
| Messaging | Live delivery with acks, optimistic send + retry, idempotent retries, edit, delete, reactions, threads, forward, typing indicators, "Seen" receipts in DMs, group chats, cursor pagination, jump-to-message, per-room drafts |
| Presence | Multi-device online/away/busy/offline, last seen (Redis-backed when scaled) |
| Notifications | @name, @channel, @here, unread badges, activity page, toasts, desktop notifications and sound (opt-in), tab-title count, muted rooms |
| Files | 10 MB uploads checked by file *content*, image previews, safe downloads, drag-drop/paste, local disk or S3/R2 |
| Search | Words, partial words, people, channels; sender / channel / date / has-file filters; only searches rooms you belong to |
| Admin | Totals, 7-day chart, top channels/people, roles, removal, audit log |
| Resilience | Reconnect banner, auto refetch after reconnect, error boundary, graceful shutdown |

## How it was verified

* `npm test` (unit) and `npm run test:e2e`: **43 end-to-end tests** against a real MongoDB with real HTTP and WebSocket clients (auth incl. refresh-token theft, permissions, private-channel isolation, realtime delivery, idempotency, threads, pagination, mentions, presence across devices, uploads incl. disguised files, search, roles, password reset, account/workspace deletion, rate limiting).
* `npm run test:multi`: two API instances + Redis (cross-instance messages, typing, presence, shared rate limits).
* Real-browser run (headless Firefox, two users at once): login, live messages, typing, reactions, threads, mention toasts, search -> jump, forward, mute, profile, admin, mobile layout. No console errors.
* Load test (`npm run loadtest`): 1,000 concurrent sockets, zero failures (numbers in `DEPLOYMENT.md`).
* **Not verified here:** the Docker images and nginx config (no Docker in the build environment), real S3/SMTP providers, Chrome/Safari (Firefox only). Test these in staging.

## Architecture

```
React (Vite, Tailwind 4, TanStack Query, Zustand)
   |  REST /api/v1                |  Socket.IO (websocket-only)
Express 5 API  <-- same services -->  Socket.IO server (+ Redis adapter)
   |                                   |
MongoDB (Mongoose)     Redis (presence, rate limits, adapter, BullMQ)     S3 or local /uploads
```
Messages are saved to MongoDB before they are broadcast. Rooms: `user:<id>`, `workspace:<id>`, `channel:<id>`, `conversation:<id>`; sockets only join rooms they have membership for. REST and sockets share one service layer.

```
server/src   config/  middlewares/  utils/  jobs/  sockets/  modules/{auth,workspaces,channels,conversations,messages,notifications,attachments,search}
server/tests e2e + unit      server/scripts  loadtest + multi-instance test
client/src   pages/  components/  hooks/  store/  socket/  lib/
```

Design decisions: reactions are stored compactly on the message; a workspace doubles as the organization; threads are one level deep; deleted accounts are anonymised, not erased from history.

## API summary (`/api/v1`, Bearer access token)

`auth`: register, login, refresh, logout, forgot-password, reset-password, verify-email, resend-verification, change-password, me (GET/PATCH/DELETE), mute, sessions
`workspaces`: create, list, join, bootstrap, update, invite, invite-code/regenerate, members (role/remove), transfer, delete, analytics, audit
`channels`: create, join, leave, update, members, delete  |  `conversations`: create/open
`rooms/:type/:id/messages` (before / after / around), pins, read  |  `messages/:id` replies, edit, delete, reactions, pin
`search`, `notifications`, `uploads`  |  `GET /api/health`, `GET /api/ready`

Socket events: `message:send|edit|delete|read`, `reaction:add`, `message:pin`, `typing:start|stop`, `presence:set` (client to server); `message:new|updated|read`, `typing`, `presence:update`, `notification:new`, `workspace:changed|removed`, `channel:deleted` (server to client).

See `DEPLOYMENT.md` for production setup, scaling, and known limits.
