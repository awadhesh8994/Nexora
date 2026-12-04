import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { sendMail } from '../utils/mailer.js';

let emailQueue = null;

/** Starts BullMQ workers when REDIS_URL is set. Without Redis, emails are sent inline. */
export function startJobs() {
  if (!env.redisUrl) return null;
  const connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
  emailQueue = new Queue('email', { connection });
  const worker = new Worker('email', async (job) => sendMail(job.data), { connection, concurrency: 5 });
  worker.on('failed', (job, e) => console.error('[jobs] email failed', job?.id, e.message));
  console.log('[jobs] BullMQ email worker started');
  return { worker, queue: emailQueue, connection };
}

export async function enqueueEmail(data) {
  if (emailQueue) {
    return emailQueue.add('send', data, { attempts: 3, backoff: { type: 'exponential', delay: 3000 }, removeOnComplete: true, removeOnFail: 100 });
  }
  return sendMail(data).catch((e) => console.error('[mail] failed', e.message));
}
