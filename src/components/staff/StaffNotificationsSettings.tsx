import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native'
import {
  getMyStaffNotifications,
  getMyStaffNotificationPreferences,
  getStaffNotificationCategoryLabel,
  markMyStaffNotificationRead,
  registerMyStaffNotificationDevice,
  saveMyStaffNotificationPreferences,
  STAFF_NOTIFICATION_CATEGORIES,
  type StaffNotification,
  type StaffNotificationCategory,
  type StaffNotificationChannel,
  type StaffNotificationPreferences,
} from '../../data/staffNotifications'
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from './staffTheme'

const CHANNELS: Array<{ key: StaffNotificationChannel; label: string }> = [
  { key: 'in_app', label: 'In-app' },
  { key: 'push', label: 'Mobile push' },
  { key: 'email', label: 'Email' },
]

function formatTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value
  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Johannesburg',
  }).format(date)
}

export function StaffNotificationsSettings() {
  const [preferences, setPreferences] = useState<StaffNotificationPreferences | null>(null)
  const [savedPreferences, setSavedPreferences] = useState<StaffNotificationPreferences | null>(null)
  const [notifications, setNotifications] = useState<StaffNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [registering, setRegistering] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [readingId, setReadingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextPreferences, nextNotifications] = await Promise.all([
        getMyStaffNotificationPreferences(),
        getMyStaffNotifications(),
      ])
      setPreferences(nextPreferences)
      setSavedPreferences(nextPreferences)
      setNotifications(nextNotifications)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Staff notifications could not be loaded.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  function updatePreference(
    category: StaffNotificationCategory,
    channel: StaffNotificationChannel,
    enabled: boolean,
  ) {
    setPreferences((current) =>
      current
        ? {
            ...current,
            [category]: { ...current[category], [channel]: enabled },
          }
        : current,
    )
    setNotice(null)
  }

  async function savePreferences() {
    if (!preferences) return
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      const saved = await saveMyStaffNotificationPreferences(preferences)
      setPreferences(saved)
      setSavedPreferences(saved)
      setNotice('Your notification preferences were saved.')
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'Notification preferences could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function enablePushOnDevice() {
    setRegistering(true)
    setError(null)
    setNotice(null)
    try {
      const result = await registerMyStaffNotificationDevice()
      if (result === 'registered') {
        setNotice('Push notifications are enabled for this device.')
      } else if (result === 'permission-denied') {
        setNotice('Device notification permission was not granted. You can enable it in your device settings.')
      } else {
        setNotice('Mobile push registration is unavailable in this environment. Use a physical device with a configured VEYRA build.')
      }
    } catch (registerError) {
      setError(
        registerError instanceof Error
          ? registerError.message
          : 'Push notifications could not be enabled on this device.',
      )
    } finally {
      setRegistering(false)
    }
  }

  async function markAsRead(notification: StaffNotification) {
    setReadingId(notification.id)
    setError(null)
    try {
      await markMyStaffNotificationRead(notification.id)
      setNotifications((current) =>
        current.map((item) =>
          item.id === notification.id
            ? { ...item, readAt: new Date().toISOString() }
            : item,
        ),
      )
    } catch (readError) {
      setError(
        readError instanceof Error
          ? readError.message
          : 'The notification could not be marked as read.',
      )
    } finally {
      setReadingId(null)
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Notifications</Text>
      <Text style={styles.description}>
        Choose how you receive support, safety, and system updates.
      </Text>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}

      <View style={styles.section}>
        <View style={styles.preferenceHeader}>
          <Text style={styles.body}>Notification type</Text>
          <View style={styles.switchRow}>
            {CHANNELS.map((channel) => (
              <Text key={channel.key} style={styles.channelHeading}>{channel.label}</Text>
            ))}
          </View>
        </View>
        {STAFF_NOTIFICATION_CATEGORIES.map((category) => (
          <View key={category} style={styles.preferenceRow}>
            <Text style={styles.body}>{getStaffNotificationCategoryLabel(category)}</Text>
            <View style={styles.switchRow}>
              {CHANNELS.map((channel) => (
                <Switch
                  accessibilityLabel={`${getStaffNotificationCategoryLabel(category)}: ${channel.label}`}
                  disabled={!preferences || saving}
                  key={channel.key}
                  onValueChange={(enabled) => updatePreference(category, channel.key, enabled)}
                  value={preferences?.[category][channel.key] ?? false}
                />
              ))}
            </View>
          </View>
        ))}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Delivery details</Text>
        <Text style={styles.caption}>
          Email preferences are saved, but email delivery is unavailable until an email provider is configured.
        </Text>
        <Text style={styles.caption}>
          Mobile push requires device permission and registration. The support portal does not receive browser push.
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={registering}
          onPress={() => void enablePushOnDevice()}
          style={[styles.button, registering && styles.disabled]}
        >
          <Text style={styles.buttonText}>
            {registering ? 'Enabling push…' : 'Enable push on this device'}
          </Text>
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={!preferences || saving || JSON.stringify(preferences) === JSON.stringify(savedPreferences)}
        onPress={() => void savePreferences()}
        style={[
          styles.button,
          (!preferences || saving || JSON.stringify(preferences) === JSON.stringify(savedPreferences)) && styles.disabled,
        ]}
      >
        <Text style={styles.buttonText}>{saving ? 'Saving preferences…' : 'Save notification preferences'}</Text>
      </Pressable>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.flex}>
            <Text style={styles.sectionTitle}>Recent notifications</Text>
            <Text style={styles.caption}>Your latest in-app staff alerts.</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            onPress={() => setRefreshKey((key) => key + 1)}
            style={[styles.refreshButton, loading && styles.disabled]}
          >
            <Text style={styles.refreshText}>{loading ? 'Loading…' : 'Refresh'}</Text>
          </Pressable>
        </View>
        {loading ? (
          <ActivityIndicator color={COLORS.accent} />
        ) : notifications.length ? (
          notifications.map((notification) => (
            <View key={notification.id} style={styles.notificationRow}>
              <View style={styles.flex}>
                <Text style={styles.body}>
                  {!notification.readAt ? '• ' : ''}{notification.title}
                </Text>
                <Text style={styles.caption}>{notification.body}</Text>
                <Text style={styles.timestamp}>{formatTime(notification.createdAt)}</Text>
              </View>
              {!notification.readAt ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={readingId === notification.id}
                  onPress={() => void markAsRead(notification)}
                >
                  <Text style={styles.refreshText}>
                    {readingId === notification.id ? 'Saving…' : 'Mark read'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ))
        ) : !error ? (
          <Text style={styles.body}>No in-app notifications yet.</Text>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  panel: {
    gap: 12,
    padding: 14,
    borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  title: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  description: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  section: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: COLORS.cardRaised,
  },
  sectionTitle: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  body: { color: COLORS.text, fontSize: 11, lineHeight: 17, flex: 1 },
  caption: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  channelHeading: {
    color: COLORS.muted,
    fontSize: 9,
    flex: 1,
    textAlign: 'center',
  },
  preferenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  preferenceRow: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 6,
  },
  switchRow: {
    width: '50%',
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  notificationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 9,
  },
  timestamp: { color: COLORS.muted, fontSize: 9, marginTop: 3 },
  flex: { flex: 1, gap: 3 },
  button: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
  },
  buttonText: { color: COLORS.background, fontSize: 11, fontWeight: '800' },
  refreshButton: { paddingHorizontal: 8, paddingVertical: 6 },
  refreshText: { color: COLORS.text, fontSize: 10, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  error: {
    color: '#8a2923',
    backgroundColor: '#fce8e7',
    borderRadius: 9,
    padding: 9,
    fontSize: 11,
    lineHeight: 16,
  },
  notice: {
    color: COLORS.text,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 9,
    padding: 9,
    fontSize: 11,
    lineHeight: 16,
  },
})
