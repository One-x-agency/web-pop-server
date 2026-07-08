import cron from 'node-cron';
import db from '@/shared/helpers/database.helper.js';
import { reminderQueue } from '@/queues/reminder.queue.js';
import dayjs from 'dayjs';
import { calculateNextTrigger } from '@/modules/recurrence/recurrence.service.js';
import env from '@/shared/configs/env.js';
import { wrapInHttpsProxy } from '@/shared/utilities/image-proxy.js';
import Logger from '@/shared/configs/logger.js';

// Build the icon URL the same way ReminderService.formatReminder does, instead
// of trusting files.url (whose stored endpoint may be a stale localhost value).
const buildIconUrl = (reminder: any): string | null => {
  let iconUrl: string | null = null;
  if (reminder.icon_key) {
    iconUrl = `${env.FILE_STORAGE_ENDPOINT}/${reminder.icon_key}`;
  } else if (typeof reminder.icon === 'string' && reminder.icon.startsWith('http')) {
    iconUrl = reminder.icon;
  }
  return wrapInHttpsProxy(iconUrl);
};

let isRunning = false;

export const initScheduler = () => {
  // Check for due reminders every 10 seconds
  cron.schedule('*/10 * * * * *', async () => {
    if (isRunning) return; // a slow tick must not overlap the next one
    isRunning = true;
    try {
      const now = dayjs().toISOString();
      const dueReminders = await db.queryAll(
        `SELECT r.*, f.key as icon_key
        FROM reminders r
        LEFT JOIN files f ON f.id::text = r.icon
        WHERE r.is_active = true
        AND r.is_paused = false
        AND r.next_trigger_at <= $1`,
        [now]
      );

      for (const reminder of dueReminders) {
        // A reminder past its end date is retired without sending.
        if (reminder.end_at && dayjs(reminder.next_trigger_at).isAfter(reminder.end_at)) {
          await db.query(
            'UPDATE reminders SET is_active = false, updated_at = NOW() WHERE id = $1',
            [reminder.id]
          );
          continue;
        }

        const nextTriggerAt = calculateNextTrigger({
          startAt: new Date(reminder.start_at),
          recurrenceType: reminder.recurrence_type,
          recurrenceInterval: reminder.recurrence_interval,
          timezone: reminder.timezone,
          endAt: reminder.end_at,
        });

        // Enqueue first, then advance the row. If the process dies in between,
        // the next tick re-enqueues the same jobId and BullMQ dedupes it (the
        // queue retains finished jobs long enough for the id to still exist).
        const jobId = `reminder-${reminder.id}-${dayjs(reminder.next_trigger_at).unix()}`;
        await reminderQueue.add('send-notification', {
          reminderId: reminder.id,
          userId: reminder.user_id,
          title: reminder.title,
          message: reminder.message,
          icon: buildIconUrl(reminder),
        }, { jobId });

        // No further occurrences (e.g. 'once', or end date reached) → deactivate.
        await db.query(
          'UPDATE reminders SET next_trigger_at = $1, is_active = $2, updated_at = NOW() WHERE id = $3',
          [nextTriggerAt, nextTriggerAt !== null, reminder.id]
        );
      }
    } catch (error) {
      Logger.error(`Scheduler Error: ${error}`);
    } finally {
      isRunning = false;
    }
  });
};
