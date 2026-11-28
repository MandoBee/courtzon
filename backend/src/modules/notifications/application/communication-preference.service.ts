import { notificationPreferenceRepository } from '../infrastructure/repositories/notification-preference.repository.js';

export const communicationPreferenceService = {
  async get(userId: number) {
    const types = await notificationPreferenceRepository.listEnabledTypes();
    const prefs = await notificationPreferenceRepository.listUserPreferences(userId);

    const prefMap = new Map<number, any>();
    for (const p of prefs) {
      prefMap.set((p as any).category_id, p);
    }

    const channelPrefs = await notificationPreferenceRepository.listUserChannelPreferences(userId);

    const channelPrefMap = new Map<string, any>();
    for (const cp of channelPrefs) {
      const channels = typeof (cp as any).channels === 'string' ? JSON.parse((cp as any).channels) : (cp as any).channels;
      channelPrefMap.set((cp as any).category_slug, {
        ...(cp as any),
        channels,
      });
    }

    const preferences = types.map((type: any) => {
      const userPref = prefMap.get(type.id);
      const defaultChannels = typeof type.default_channels === 'string'
        ? JSON.parse(type.default_channels)
        : type.default_channels;

      return {
        notification_type_id: type.id,
        code: type.code,
        event_key: type.event_key,
        name: type.name,
        category: type.category,
        priority: type.priority,
        channels: channelPrefMap.get(type.category)?.channels ?? defaultChannels,
        is_allowed: userPref ? Boolean(userPref.is_allowed) : true,
        push_enabled: userPref ? Boolean(userPref.push_enabled) : defaultChannels.includes('push'),
        email_enabled: userPref ? Boolean(userPref.email_enabled) : defaultChannels.includes('email'),
        sms_enabled: userPref ? Boolean(userPref.sms_enabled) : defaultChannels.includes('sms'),
      };
    });

    const quietHours = await notificationPreferenceRepository.listActiveQuietHours(userId);

    return {
      preferences,
      quiet_hours: quietHours,
    };
  },

  async update(
    userId: number,
    preferences: Array<{
      notification_type_id: number;
      is_allowed?: boolean;
      push_enabled?: boolean;
      email_enabled?: boolean;
      sms_enabled?: boolean;
      channels?: string[];
    }>,
  ) {
    for (const pref of preferences) {
      if (pref.channels) {
        const typeRows = await notificationPreferenceRepository.findCategoryByTypeId(pref.notification_type_id);
        if (typeRows.length) {
          const category = (typeRows[0] as any).category;
          await notificationPreferenceRepository.upsertChannelPreference(
            userId,
            category,
            JSON.stringify(pref.channels),
          );
        }
      }

      await notificationPreferenceRepository.upsertNotificationPreference(
        userId,
        pref.notification_type_id,
        pref.is_allowed,
        pref.push_enabled,
        pref.email_enabled,
        pref.sms_enabled,
      );
    }

    return this.get(userId);
  },

  async getQuietHours(userId: number) {
    return await notificationPreferenceRepository.listActiveQuietHours(userId);
  },

  async upsertQuietHours(
    userId: number,
    data: {
      weekday?: string | null;
      start_time: string;
      end_time: string;
      timezone?: string;
    },
  ) {
    await notificationPreferenceRepository.upsertQuietHoursWithActive(
      userId,
      data.weekday,
      data.start_time,
      data.end_time,
      data.timezone,
    );

    return this.getQuietHours(userId);
  },
};
