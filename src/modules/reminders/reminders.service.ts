import env from '@/shared/configs/env.js';
import { wrapInHttpsProxy } from '@/shared/utilities/image-proxy.js';

export class ReminderService {
    /**
     * Formats a raw database reminder row into a clean API response object.
     * This centralizes URL generation and image proxying logic.
     */
    static formatReminder(row: any) {
        if (!row) return null;

        // Build the icon URL
        let iconUrl = null;
        
        if (row.key) {
            // It's a file from our storage
            iconUrl = `${env.FILE_STORAGE_ENDPOINT}/${row.key}`;
        } else if (typeof row.icon === 'string' && row.icon.startsWith('http')) {
            // It's a legacy or external HTTP link
            iconUrl = row.icon;
        }

        // Apply HTTPS proxy to avoid Mixed Content errors in production
        const proxiedIconUrl = wrapInHttpsProxy(iconUrl);

        return {
            id: row.id,
            title: row.title,
            message: row.message,
            iconFileId: row.icon, // Keep original icon field as iconFileId
            iconUrl: proxiedIconUrl,
            startAt: row.start_at,
            endAt: row.end_at,
            recurrenceType: row.recurrence_type,
            recurrenceInterval: row.recurrence_interval,
            timezone: row.timezone,
            nextTriggerAt: row.next_trigger_at,
            isActive: row.is_active,
            isPaused: row.is_paused,
            tags: row.tags || []
        };
    }

    /**
     * Map over multiple rows
     */
    static formatReminders(rows: any[]) {
        return rows.map(row => this.formatReminder(row));
    }
}
