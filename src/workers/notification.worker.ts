import { Worker, Job } from 'bullmq';
import redis from '@/lib/redis.js';
import db from '@/shared/helpers/database.helper.js';
import admin from '@/lib/firebase.js';
import Logger from '@/shared/configs/logger.js';

export const initWorker = () => {
  const worker = new Worker(
    'reminder-notifications',
    async (job: Job) => {
      const { reminderId, userId, title, message, icon } = job.data;

      // 1. Get user's device tokens
      const devices = await db.queryAll('SELECT fcm_token FROM devices WHERE user_id = $1', [userId]);
      const tokens = devices.map((d: any) => d.fcm_token);

      if (tokens.length === 0) return;

      // 2. Send multicast notification
      let response;
      try {
        response = await admin.messaging().sendEachForMulticast({
          tokens,
          data: {
            title,
            body: message || '',
            icon: icon || '',
            image: icon || '', // User specifically wants the image
            reminderId: reminderId,
            link: `/app/reminders/${reminderId}`
          },
        });
      } catch (error) {
        Logger.error(`Push Send Error: ${error}`);
        await db.query(
          'INSERT INTO notification_logs (status, error, reminder_id, user_id) VALUES ($1, $2, $3, $4)',
          ['failed', (error as any).message, reminderId, userId]
        );
        throw error; // let BullMQ retry with backoff
      }

      // 3. Log results — sendEachForMulticast resolves even when every
      // delivery failed, so the status has to come from the counts.
      const delivered = response.successCount > 0;
      const firstError = response.responses.find((r) => !r.success)?.error?.message;
      await db.query(
        'INSERT INTO notification_logs (status, error, reminder_id, user_id) VALUES ($1, $2, $3, $4)',
        [delivered ? 'sent' : 'failed', delivered ? null : (firstError || 'All deliveries failed'), reminderId, userId]
      );

      // 4. Remove tokens FCM reports as gone
      if (response.failureCount > 0) {
        const tokensToRemove: string[] = [];
        response.responses.forEach((resp, idx) => {
          if (!resp.success) {
            const error = resp.error?.code;
            if (error === 'messaging/invalid-registration-token' || error === 'messaging/registration-token-not-registered') {
              tokensToRemove.push(tokens[idx]);
            }
          }
        });

        if (tokensToRemove.length > 0) {
          await db.query('DELETE FROM devices WHERE fcm_token = ANY($1)', [tokensToRemove]);
        }
      }
    },
    { connection: redis }
  );

  worker.on('error', (err) => {
    Logger.error(`Worker Error: ${err}`);
  });

  worker.on('completed', (job) => {
    Logger.info(`Job ${job.id} completed`);
  });

  worker.on('failed', (job, err) => {
    Logger.error(`Job ${job?.id} failed: ${err}`);
  });
};
