import type { Request, Response, NextFunction } from 'express';
import type { DatabaseClient } from '@/shared/helpers/database.helper.js';
import { calculateNextTrigger } from '@/modules/recurrence/recurrence.service.js';
import { z } from 'zod';
import { ReminderService } from './reminders.service.js';

export const reminderSchema = {
  body: z.object({
    title: z.string().min(1),
    message: z.string().optional().nullable(),
    iconFileId: z.string().uuid().optional().nullable(),
    startAt: z.string().datetime(),
    endAt: z.string().datetime().optional(),
    recurrenceType: z.enum(['once', 'secondly', 'minutely', 'hourly', 'daily', 'weekly', 'monthly', 'custom']),
    recurrenceInterval: z.number().optional(),
    timezone: z.string().default('UTC'),
    tagIds: z.array(z.string()).optional(),
  })
};

export const createReminder = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const data = req.body;
  const user = (req as any).user;

  const nextTriggerAt = calculateNextTrigger({
    startAt: new Date(data.startAt),
    recurrenceType: data.recurrenceType,
    recurrenceInterval: data.recurrenceInterval,
    timezone: data.timezone,
    endAt: data.endAt ? new Date(data.endAt) : null,
  });

  await db.begin();
  try {
    const reminderRow = await db.queryOne(
      `INSERT INTO reminders 
      (title, message, icon, start_at, end_at, recurrence_type, recurrence_interval, timezone, next_trigger_at, user_id) 
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) 
      RETURNING id`,
      [data.title, data.message, data.iconFileId, data.startAt, data.endAt, data.recurrenceType, data.recurrenceInterval, data.timezone, nextTriggerAt, user.id]
    );

    const row = await db.queryOne(
      `SELECT r.*, f.key
      FROM reminders r
      LEFT JOIN files f ON f.id::text = r.icon
      WHERE r.id = $1 AND r.user_id = $2`,
      [reminderRow.id, user.id]
    );

    if (data.tagIds?.length) {
      await db.query(
        'INSERT INTO reminder_tags (reminder_id, tag_id) SELECT $1, unnest($2::uuid[])',
        [reminderRow.id, data.tagIds]
      );
    }

    await db.commit();
    res.status(201).json({ success: true, data: ReminderService.formatReminder(row) });
  } catch (error) {
    await db.rollback();
    next(error);
  }
};

export const getReminders = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const user = (req as any).user;
  const rows = await db.queryAll(
    `SELECT r.*, f.key,
    COALESCE(json_agg(t.*) FILTER (WHERE t.id IS NOT NULL), '[]') as tags
    FROM reminders r
    LEFT JOIN files f ON f.id::text = r.icon
    LEFT JOIN reminder_tags rt ON r.id = rt.reminder_id
    LEFT JOIN tags t ON rt.tag_id = t.id
    WHERE r.user_id = $1
    GROUP BY r.id, f.key
    ORDER BY r.next_trigger_at ASC`,
    [user.id]
  );
  res.json({ success: true, data: ReminderService.formatReminders(rows) });
};

export const updateReminderSchema = {
  body: z.object({
    title: z.string().min(1).optional(),
    message: z.string().optional().nullable(),
    iconFileId: z.string().uuid().optional().nullable(),
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime().optional().nullable(),
    recurrenceType: z.enum(['once', 'secondly', 'minutely', 'hourly', 'daily', 'weekly', 'monthly', 'custom']).optional(),
    recurrenceInterval: z.number().optional(),
    timezone: z.string().optional(),
    tagIds: z.array(z.string()).optional(),
  })
};

export const updateReminder = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const idParam = req.params.id;
  const id = Array.isArray(idParam) ? idParam[0] : idParam;
  const data = req.body;
  const user = (req as any).user;

  if (!id) return res.status(400).json({ success: false, message: 'Invalid reminder id' });

  const existing = await db.queryOne('SELECT * FROM reminders WHERE id = $1 AND user_id = $2', [id, user.id]);
  if (!existing) return res.status(404).json({ success: false, message: 'Not found' });

  const hasScheduleChange = data.startAt || data.recurrenceType || data.recurrenceInterval || data.timezone || data.endAt !== undefined;
  const isExpired = !existing.next_trigger_at || new Date(existing.next_trigger_at) < new Date();

  let nextTriggerAt = existing.next_trigger_at;

  if (hasScheduleChange || isExpired) {
    const endAt = data.endAt !== undefined ? data.endAt : existing.end_at;
    nextTriggerAt = calculateNextTrigger({
      startAt: new Date(data.startAt || existing.start_at),
      recurrenceType: data.recurrenceType || existing.recurrence_type,
      recurrenceInterval: data.recurrenceInterval !== undefined ? data.recurrenceInterval : existing.recurrence_interval,
      timezone: data.timezone || existing.timezone,
      endAt: endAt ? new Date(endAt) : null,
    });
  }

  await db.begin();
  try {
    const updatedRow = await db.queryOne(
      `UPDATE reminders SET 
      title = $1,
      message = $2,
      icon = $3,
      start_at = $4,
      end_at = $5,
      recurrence_type = $6,
      recurrence_interval = $7,
      timezone = $8,
      next_trigger_at = $9,
      updated_at = NOW()
      WHERE id = $10 AND user_id = $11
      RETURNING id`,
      [
        data.title !== undefined ? data.title : existing.title,
        data.message !== undefined ? data.message : existing.message,
        data.iconFileId !== undefined ? data.iconFileId : existing.icon,
        data.startAt !== undefined ? data.startAt : existing.start_at,
        data.endAt !== undefined ? data.endAt : existing.end_at,
        data.recurrenceType !== undefined ? data.recurrenceType : existing.recurrence_type,
        data.recurrenceInterval !== undefined ? data.recurrenceInterval : existing.recurrence_interval,
        data.timezone !== undefined ? data.timezone : existing.timezone,
        nextTriggerAt,
        id,
        user.id
      ]
    );

    const row = await db.queryOne(
      `SELECT r.*, f.key
      FROM reminders r
      LEFT JOIN files f ON f.id::text = r.icon
      WHERE r.id = $1 AND r.user_id = $2`,
      [updatedRow.id, user.id]
    );

    if (data.tagIds) {
      await db.query('DELETE FROM reminder_tags WHERE reminder_id = $1', [id]);
      if (data.tagIds.length) {
        await db.query(
          'INSERT INTO reminder_tags (reminder_id, tag_id) SELECT $1, unnest($2::uuid[])',
          [id, data.tagIds]
        );
      }
    }

    await db.commit();
    res.json({ success: true, data: ReminderService.formatReminder(row) });
  } catch (error) {
    await db.rollback();
    next(error);
  }
};

export const deleteReminder = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const idParam = req.params.id;
  const id = Array.isArray(idParam) ? idParam[0] : idParam;
  const user = (req as any).user;
  if (!id) return res.status(400).json({ success: false, message: 'Invalid reminder id' });
  await db.query('DELETE FROM reminders WHERE id = $1 AND user_id = $2', [id, user.id]);
  res.json({ success: true, message: 'Deleted' });
};

export const toggleStatusSchema = {
  body: z.object({
    isPaused: z.boolean(),
  })
};

export const toggleReminderStatus = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const { id } = req.params;
  const { isPaused } = req.body;
  const user = (req as any).user;
  const result = await db.query(
    'UPDATE reminders SET is_paused = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3',
    [isPaused, id as string, user.id]
  );
  if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Not found' });
  res.json({ success: true, message: 'Status updated' });
};

export const snoozeSchema = {
  body: z.object({
    minutes: z.number().int().min(1).max(24 * 60).default(15),
  })
};

export const snoozeReminder = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const { id } = req.params;
  const { minutes = 15 } = req.body;
  const user = (req as any).user;

  const nextTrigger = new Date(Date.now() + minutes * 60000);

  const result = await db.query(
    'UPDATE reminders SET next_trigger_at = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3',
    [nextTrigger.toISOString(), id as string, user.id]
  );
  if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Not found' });

  res.json({ success: true, message: `Snoozed for ${minutes} minutes`, data: { nextTrigger } });
};

export const completeReminder = async (req: Request, res: Response, next: NextFunction, db: DatabaseClient) => {
  const { id } = req.params;
  const user = (req as any).user;
  
  const reminder = await db.queryOne('SELECT * FROM reminders WHERE id = $1 AND user_id = $2', [id, user.id]);
  if (!reminder) return res.status(404).json({ success: false, message: 'Not found' });
  
  if (reminder.recurrence_type === 'once') {
    await db.query('UPDATE reminders SET is_active = false, updated_at = NOW() WHERE id = $1', [id as string]);
  } else {
    const nextTriggerAt = calculateNextTrigger({
      startAt: new Date(reminder.start_at),
      recurrenceType: reminder.recurrence_type,
      recurrenceInterval: reminder.recurrence_interval,
      timezone: reminder.timezone,
      endAt: reminder.end_at,
    });
    await db.query('UPDATE reminders SET next_trigger_at = $1, updated_at = NOW() WHERE id = $2', [nextTriggerAt, id as string]);
  }
  
  res.json({ success: true, message: 'Marked as completed' });
};
