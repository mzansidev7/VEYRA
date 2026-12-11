import * as Device from 'expo-device'
import { supabaseClient } from '../lib/supabaseClient'

export type StaffAuthSession = {
  sessionId: string
  clientType: 'mobile_app' | 'support_portal'
  deviceLabel: string
  firstSeenAt: string
  lastSeenAt: string
  isCurrent: boolean
  isRevoked: boolean
  isSignedOut: boolean
}

export type StaffSecurityEvent = {
  action: string
  createdAt: string
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Staff security response is invalid: ${field}.`)
  }
  return value
}

async function rpc(name: string, args?: JsonRecord): Promise<unknown> {
  if (!supabaseClient) {
    throw new Error('Supabase is not configured for staff security.')
  }
  const { data, error } = await supabaseClient.rpc(name, args)
  if (error) throw new Error(`Staff security request failed: ${error.message}`)
  return data
}

export async function recordMyStaffAuthSession() {
  const deviceLabel =
    [Device.modelName, Device.osName, Device.osVersion]
      .filter((part): part is string => Boolean(part))
      .join(' · ')
      .slice(0, 160) || 'VEYRA mobile app'
  await rpc('record_my_staff_auth_session', {
    p_client_type: 'mobile_app',
    p_device_label: deviceLabel,
  })
}

export async function recordMyStaffSecurityEvent(
  action: 'staff.mfa.enrolled' | 'staff.mfa.challenge.succeeded',
) {
  await rpc('record_my_staff_security_event', { p_action: action })
}

export async function getMyStaffAuthSessions(): Promise<StaffAuthSession[]> {
  const value = await rpc('get_my_staff_auth_sessions')
  if (!Array.isArray(value)) {
    throw new Error('Staff security sessions returned an invalid response.')
  }
  return value.map((item, index) => {
    const field = `sessions[${index}]`
    if (!isRecord(item)) {
      throw new Error(`Staff security response is invalid: ${field}.`)
    }
    if (item.client_type !== 'mobile_app' && item.client_type !== 'support_portal') {
      throw new Error(`Staff security response is invalid: ${field}.client_type.`)
    }
    if (
      typeof item.is_current !== 'boolean' ||
      typeof item.is_revoked !== 'boolean' ||
      typeof item.is_signed_out !== 'boolean'
    ) {
      throw new Error(`Staff security response is invalid: ${field}.status.`)
    }
    return {
      sessionId: requiredString(item.session_id, `${field}.session_id`),
      clientType: item.client_type,
      deviceLabel: requiredString(item.device_label, `${field}.device_label`),
      firstSeenAt: requiredString(item.first_seen_at, `${field}.first_seen_at`),
      lastSeenAt: requiredString(item.last_seen_at, `${field}.last_seen_at`),
      isCurrent: item.is_current,
      isRevoked: item.is_revoked,
      isSignedOut: item.is_signed_out,
    }
  })
}

export async function getMyStaffSecurityHistory(
  limit = 30,
): Promise<StaffSecurityEvent[]> {
  const value = await rpc('get_my_staff_security_history', { p_limit: limit })
  if (!Array.isArray(value)) {
    throw new Error('Staff security history returned an invalid response.')
  }
  return value.map((item, index) => {
    const field = `history[${index}]`
    if (!isRecord(item)) {
      throw new Error(`Staff security response is invalid: ${field}.`)
    }
    return {
      action: requiredString(item.action, `${field}.action`),
      createdAt: requiredString(item.created_at, `${field}.created_at`),
    }
  })
}

export async function signOutOtherStaffSessions() {
  if (!supabaseClient) {
    throw new Error('Supabase is not configured for staff security.')
  }
  const { error: signOutError } = await supabaseClient.auth.signOut({
    scope: 'others',
  })
  if (signOutError) {
    throw new Error(`Other sessions could not be signed out: ${signOutError.message}`)
  }
  try {
    await rpc('record_my_staff_security_event', {
      p_action: 'staff.sessions.signed_out_others',
    })
  } catch (auditError: unknown) {
    const reason =
      auditError instanceof Error ? ` ${auditError.message}` : ''
    throw new Error(
      `Other sessions were signed out, but the security event could not be recorded.${reason}`,
    )
  }
}
