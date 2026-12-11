import Constants, { ExecutionEnvironment } from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { supabaseClient } from '../lib/supabaseClient'

export const STAFF_NOTIFICATION_CATEGORIES = [
  'new_support_tickets',
  'ticket_assignments',
  'escalations',
  'user_reports',
  'system_announcements',
] as const

export type StaffNotificationCategory =
  (typeof STAFF_NOTIFICATION_CATEGORIES)[number]
export type StaffNotificationChannel = 'in_app' | 'email' | 'push'
export type StaffNotificationPreferences = Record<
  StaffNotificationCategory,
  Record<StaffNotificationChannel, boolean>
>
export type StaffNotification = {
  id: string
  notificationType: StaffNotificationCategory
  title: string
  body: string
  createdAt: string
  readAt: string | null
}

type JsonRecord = Record<string, unknown>

const CATEGORY_LABELS: Record<StaffNotificationCategory, string> = {
  new_support_tickets: 'New support tickets',
  ticket_assignments: 'Ticket assignments',
  escalations: 'Escalations',
  user_reports: 'User reports',
  system_announcements: 'System announcements',
}

export function getStaffNotificationCategoryLabel(
  category: StaffNotificationCategory,
) {
  return CATEGORY_LABELS[category]
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCategory(value: unknown): value is StaffNotificationCategory {
  return (
    typeof value === 'string' &&
    STAFF_NOTIFICATION_CATEGORIES.some((category) => category === value)
  )
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Staff notification response is invalid: ${field}.`)
  }
  return value
}

async function rpc(name: string, args?: JsonRecord): Promise<unknown> {
  if (!supabaseClient) {
    throw new Error('Supabase is not configured for staff notifications.')
  }
  const { data, error } = await supabaseClient.rpc(name, args)
  if (error) {
    throw new Error(`Staff notification request failed: ${error.message}`)
  }
  return data
}

function parseCategoryPreferences(
  value: unknown,
  category: StaffNotificationCategory,
): Record<StaffNotificationChannel, boolean> {
  if (!isRecord(value)) {
    throw new Error(`Staff notification preference is invalid: ${category}.`)
  }
  const { in_app, email, push } = value
  if (
    typeof in_app !== 'boolean' ||
    typeof email !== 'boolean' ||
    typeof push !== 'boolean'
  ) {
    throw new Error(`Staff notification preference is invalid: ${category}.`)
  }
  return { in_app, email, push }
}

export function parseStaffNotificationPreferences(
  value: unknown,
): StaffNotificationPreferences {
  if (!isRecord(value)) {
    throw new Error('Staff notification preferences returned an invalid response.')
  }
  return {
    new_support_tickets: parseCategoryPreferences(
      value.new_support_tickets,
      'new_support_tickets',
    ),
    ticket_assignments: parseCategoryPreferences(
      value.ticket_assignments,
      'ticket_assignments',
    ),
    escalations: parseCategoryPreferences(value.escalations, 'escalations'),
    user_reports: parseCategoryPreferences(value.user_reports, 'user_reports'),
    system_announcements: parseCategoryPreferences(
      value.system_announcements,
      'system_announcements',
    ),
  }
}

export async function getMyStaffNotificationPreferences() {
  return parseStaffNotificationPreferences(
    await rpc('get_my_staff_notification_preferences'),
  )
}

export async function saveMyStaffNotificationPreferences(
  preferences: StaffNotificationPreferences,
) {
  const result = await rpc('save_my_staff_notification_preferences', {
    p_preferences: preferences,
  })
  return parseStaffNotificationPreferences(result)
}

export async function getMyStaffNotifications(
  limit = 30,
): Promise<StaffNotification[]> {
  const value = await rpc('get_my_staff_notifications', { p_limit: limit })
  if (!Array.isArray(value)) {
    throw new Error('Staff notifications returned an invalid response.')
  }
  return value.map((item, index) => {
    if (!isRecord(item) || !isCategory(item.notification_type)) {
      throw new Error(`Staff notification data is invalid at row ${index + 1}.`)
    }
    return {
      id: requiredString(item.id, `notifications[${index}].id`),
      notificationType: item.notification_type,
      title: requiredString(item.title, `notifications[${index}].title`),
      body: requiredString(item.body, `notifications[${index}].body`),
      createdAt: requiredString(item.created_at, `notifications[${index}].created_at`),
      readAt:
        item.read_at === null
          ? null
          : requiredString(item.read_at, `notifications[${index}].read_at`),
    }
  })
}

export async function markMyStaffNotificationRead(notificationId: string) {
  await rpc('mark_my_staff_notification_read', {
    p_notification_id: notificationId,
  })
}

export async function registerMyStaffNotificationDevice(): Promise<
  'registered' | 'unsupported' | 'permission-denied'
> {
  if (
    Platform.OS === 'web' ||
    !Device.isDevice ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  ) {
    return 'unsupported'
  }
  if (!supabaseClient) {
    throw new Error('Supabase is not configured for staff notifications.')
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('veyra_staff', {
      name: 'VEYRA staff alerts',
      description: 'Support, safety, and system alerts for staff.',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    })
  }

  const existingPermission = await Notifications.getPermissionsAsync()
  const permission = existingPermission.granted
    ? existingPermission
    : await Notifications.requestPermissionsAsync()
  if (!permission.granted) return 'permission-denied'

  const projectId = Constants.expoConfig?.extra?.eas?.projectId
  if (typeof projectId !== 'string' || !projectId) {
    throw new Error('Push notifications are not configured for this app build.')
  }
  const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId })
  const deviceLabel =
    [Device.modelName, Device.osName, Device.osVersion]
      .filter((part): part is string => Boolean(part))
      .join(' · ')
      .slice(0, 160) || 'VEYRA mobile app'
  await rpc('register_my_staff_notification_device', {
    p_expo_push_token: tokenResult.data,
    p_platform: Platform.OS,
    p_device_label: deviceLabel,
  })
  return 'registered'
}
