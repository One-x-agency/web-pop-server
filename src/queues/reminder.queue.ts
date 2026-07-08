import { Queue } from 'bullmq';
import redis from '@/lib/redis.js';

export const reminderQueue = new Queue('reminder-notifications', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    // Keep finished jobs around: completed ones so the scheduler's jobId dedup
    // still works across a crash window, failed ones for a day of debugging.
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 24 * 3600 },
  },
});
