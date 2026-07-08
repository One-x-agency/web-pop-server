import type { Request, Response, NextFunction } from 'express';
import type { DatabaseClient } from '@/shared/helpers/database.helper.js';
import admin from '@/lib/firebase.js';
import env from '@/shared/configs/env.js';
import { wrapInHttpsProxy } from '@/shared/utilities/image-proxy.js';

export const getNotificationHistory = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const user = (req as any).user;
  const limit = parseInt(req.query.limit as string) || 20;
  const offset = parseInt(req.query.offset as string) || 0;
  const search = req.query.search as string;

  let query = `
    SELECT nl.*, r.title as reminder_title
    FROM notification_logs nl
    LEFT JOIN reminders r ON nl.reminder_id = r.id
    WHERE nl.user_id = $1
  `;
  const params: any[] = [user.id];

  if (search) {
    query += ` AND (r.title ILIKE $2 OR nl.error ILIKE $2 OR 'System Alert' ILIKE $2) `;
    params.push(`%${search}%`);
  }

  query += ` ORDER BY nl.sent_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(limit, offset);

  const history = await db.queryAll(query, params);
  res.json({ success: true, data: history });
};

export const clearNotificationHistory = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const user = (req as any).user;
  await db.query('DELETE FROM notification_logs WHERE user_id = $1', [user.id]);
  res.json({ success: true, message: 'History cleared' });
};

// sendEachForMulticast resolves even when every delivery fails, so log status
// from the counts and prune tokens FCM reports as gone.
const sendToTokens = async (db: DatabaseClient, tokens: string[], data: Record<string, string>) => {
  const response = await admin.messaging().sendEachForMulticast({ tokens, data });

  const tokensToRemove: string[] = [];
  response.responses.forEach((resp, idx) => {
    if (!resp.success) {
      const code = resp.error?.code;
      if (code === 'messaging/invalid-registration-token' || code === 'messaging/registration-token-not-registered') {
        tokensToRemove.push(tokens[idx]);
      }
    }
  });
  if (tokensToRemove.length > 0) {
    await db.query('DELETE FROM devices WHERE fcm_token = ANY($1)', [tokensToRemove]);
  }

  return {
    response,
    delivered: response.successCount > 0,
    firstError: response.responses.find((r) => !r.success)?.error?.message,
  };
};

export const testNotification = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const user = (req as any).user;
  const devices = await db.queryAll('SELECT fcm_token FROM devices WHERE user_id = $1', [user.id]);

  if (devices.length === 0) {
    return res.status(400).json({ success: false, message: 'No registered devices' });
  }

  const tokens = devices.map(d => d.fcm_token);

  try {
    const { response, delivered, firstError } = await sendToTokens(db, tokens, {
      title: 'Test Notification',
      body: 'If you see this, notifications are working!',
      icon: '',
      image: '',
      link: '/app/settings'
    });
    await db.query(
      'INSERT INTO notification_logs (status, error, user_id) VALUES ($1, $2, $3)',
      [delivered ? 'sent' : 'failed', delivered ? null : (firstError || 'All deliveries failed'), user.id]
    );
    res.json({ success: delivered, data: response });
  } catch (error) {
    await db.query(
      'INSERT INTO notification_logs (status, error, user_id) VALUES ($1, $2, $3)',
      ['failed', (error as any).message, user.id]
    );
    next(error);
  }
};

export const testReminderNotification = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const { id } = req.params;
  const user = (req as any).user;

  const reminder = await db.queryOne(
    `SELECT r.*, f.key as icon_key
    FROM reminders r
    LEFT JOIN files f ON f.id::text = r.icon
    WHERE r.id = $1 AND r.user_id = $2`,
    [id, user.id]
  );
  if (!reminder) return res.status(404).json({ success: false, message: 'Reminder not found' });

  const devices = await db.queryAll('SELECT fcm_token FROM devices WHERE user_id = $1', [user.id]);
  if (devices.length === 0) return res.status(400).json({ success: false, message: 'No registered devices' });

  // Build the icon URL like ReminderService.formatReminder does, instead of
  // trusting files.url (whose stored endpoint may be a stale localhost value).
  let iconUrl: string | null = null;
  if (reminder.icon_key) {
    iconUrl = `${env.FILE_STORAGE_ENDPOINT}/${reminder.icon_key}`;
  } else if (typeof reminder.icon === 'string' && reminder.icon.startsWith('http')) {
    iconUrl = reminder.icon;
  }
  iconUrl = wrapInHttpsProxy(iconUrl);

  const tokens = devices.map(d => d.fcm_token);

  try {
    const { response, delivered, firstError } = await sendToTokens(db, tokens, {
      title: `🔔 ${reminder.title}`,
      body: reminder.message || 'Time for your reminder!',
      icon: iconUrl || '',
      image: iconUrl || '',
      reminderId: id as string,
      link: `/app/reminders/${id}`
    });
    await db.query(
      'INSERT INTO notification_logs (status, error, reminder_id, user_id) VALUES ($1, $2, $3, $4)',
      [delivered ? 'sent' : 'failed', delivered ? null : (firstError || 'All deliveries failed'), id as string, user.id]
    );
    res.json({ success: delivered, data: response });
  } catch (error) {
    await db.query(
      'INSERT INTO notification_logs (status, error, reminder_id, user_id) VALUES ($1, $2, $3, $4)',
      ['failed', (error as any).message, id as string, user.id]
    );
    next(error);
  }
};

export const purgeQueue = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const user = (req as any).user;
  const { reminderQueue } = await import('@/queues/reminder.queue.js');
  // Only remove this user's pending jobs — a global drain would wipe every
  // user's queued notifications.
  const jobs = await reminderQueue.getJobs(['waiting', 'delayed', 'paused']);
  const ownJobs = jobs.filter((job) => job?.data?.userId === user.id);
  await Promise.all(ownJobs.map((job) => job.remove()));
  res.json({ success: true, message: `Purged ${ownJobs.length} queued notification(s)` });
};
