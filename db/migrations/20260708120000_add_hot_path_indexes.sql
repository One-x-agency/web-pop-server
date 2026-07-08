-- migrate:up

-- The scheduler polls this predicate every 10 seconds.
CREATE INDEX IF NOT EXISTS idx_reminders_due
    ON reminders (next_trigger_at)
    WHERE is_active = true AND is_paused = false;

-- Per-user lookups used by every list/dashboard endpoint.
CREATE INDEX IF NOT EXISTS idx_reminders_user_id ON reminders (user_id);
CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices (user_id);
CREATE INDEX IF NOT EXISTS idx_notification_logs_user_sent
    ON notification_logs (user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_logs_reminder_id
    ON notification_logs (reminder_id);
CREATE INDEX IF NOT EXISTS idx_tags_user_id ON tags (user_id);
CREATE INDEX IF NOT EXISTS idx_reminder_tags_tag_id ON reminder_tags (tag_id);

-- File flush scripts filter on status/age.
CREATE INDEX IF NOT EXISTS idx_files_status_created_at ON files (_status, created_at);

-- migrate:down
DROP INDEX IF EXISTS idx_reminders_due;
DROP INDEX IF EXISTS idx_reminders_user_id;
DROP INDEX IF EXISTS idx_devices_user_id;
DROP INDEX IF EXISTS idx_notification_logs_user_sent;
DROP INDEX IF EXISTS idx_notification_logs_reminder_id;
DROP INDEX IF EXISTS idx_tags_user_id;
DROP INDEX IF EXISTS idx_reminder_tags_tag_id;
DROP INDEX IF EXISTS idx_files_status_created_at;
