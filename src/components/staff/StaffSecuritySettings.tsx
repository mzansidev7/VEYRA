import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import {
  getMyStaffAuthSessions,
  getMyStaffSecurityHistory,
  signOutOtherStaffSessions,
  type StaffAuthSession,
  type StaffSecurityEvent,
} from '../../data/staffSecurity'
import { supabaseClient } from '../../lib/supabaseClient'
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from './staffTheme'

const eventLabels: Record<string, string> = {
  'staff.login.succeeded': 'Staff sign-in',
  'staff.logout': 'Signed out',
  'staff.password.changed': 'Password changed',
  'staff.mfa.enrolled': 'Authenticator enrolled',
  'staff.mfa.challenge.succeeded': 'Authenticator verified',
  'staff.sessions.signed_out_others': 'Other sessions signed out',
}

function formatTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value
  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Johannesburg',
  }).format(date)
}

export function StaffSecuritySettings() {
  const [sessions, setSessions] = useState<StaffAuthSession[]>([])
  const [history, setHistory] = useState<StaffSecurityEvent[]>([])
  const [mfaEnabled, setMfaEnabled] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!supabaseClient) throw new Error('Staff security is not configured.')
      const [nextSessions, nextHistory, factorsResult] = await Promise.all([
        getMyStaffAuthSessions(),
        getMyStaffSecurityHistory(),
        supabaseClient.auth.mfa.listFactors(),
      ])
      if (factorsResult.error) throw factorsResult.error
      setSessions(nextSessions)
      setHistory(nextHistory)
      setMfaEnabled(
        factorsResult.data.totp.some((factor) => factor.status === 'verified'),
      )
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Security details could not be loaded.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  async function signOutOthers() {
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await signOutOtherStaffSessions()
      setNotice('Other signed-in sessions have been revoked.')
      setRefreshKey((key) => key + 1)
    } catch (signOutError) {
      setError(
        signOutError instanceof Error
          ? signOutError.message
          : 'Other sessions could not be signed out.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Security &amp; login</Text>
      <Text style={styles.description}>
        Two-factor authentication is required for every staff account and cannot be disabled.
      </Text>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Two-factor authentication</Text>
        <Text style={styles.body}>
          {mfaEnabled === null
            ? loading
              ? 'Checking authenticator status…'
              : 'Authenticator status unavailable.'
            : mfaEnabled
              ? 'Authenticator app enabled for this staff account.'
              : 'No verified authenticator is registered. Staff tools remain protected until setup is complete.'}
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sessions and devices</Text>
        <Text style={styles.caption}>
          Recently observed sessions only, not a live inventory. VEYRA records devices after staff access is verified.
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={saving || loading || !sessions.some(
            (session) => !session.isCurrent && !session.isRevoked && !session.isSignedOut,
          )}
          onPress={() => void signOutOthers()}
          style={[
            styles.button,
            (saving || loading || !sessions.some(
              (session) => !session.isCurrent && !session.isRevoked && !session.isSignedOut,
            )) && styles.disabled,
          ]}
        >
          <Text style={styles.buttonText}>
            {saving ? 'Signing out…' : 'Sign out other devices'}
          </Text>
        </Pressable>
        {loading ? (
          <ActivityIndicator color={COLORS.accent} />
        ) : sessions.length ? (
          sessions.map((session) => (
            <View key={session.sessionId} style={styles.row}>
              <Text style={styles.body}>
                {session.deviceLabel}{session.isCurrent ? ' · This device' : ''}
              </Text>
              <Text style={styles.caption}>
                {session.clientType === 'mobile_app' ? 'VEYRA app' : 'Support portal'}
                {' · Last seen '}{formatTime(session.lastSeenAt)}
                {session.isRevoked ? ' · Revoked' : session.isSignedOut ? ' · Signed out' : ''}
              </Text>
            </View>
          ))
        ) : !error ? (
          <Text style={styles.body}>No sessions observed in the last 30 days.</Text>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Security and login history</Text>
        <Text style={styles.caption}>
          Security history is available in this account only; email alerts are not enabled.
        </Text>
        {loading ? (
          <ActivityIndicator color={COLORS.accent} />
        ) : history.length ? (
          history.map((event, index) => (
            <View key={`${event.action}-${event.createdAt}-${index}`} style={styles.historyRow}>
              <Text style={styles.body}>{eventLabels[event.action] ?? event.action}</Text>
              <Text style={styles.caption}>{formatTime(event.createdAt)}</Text>
            </View>
          ))
        ) : !error ? (
          <Text style={styles.body}>No security events are recorded yet.</Text>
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
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: COLORS.cardRaised,
  },
  sectionTitle: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  body: { color: COLORS.text, fontSize: 11, lineHeight: 17 },
  caption: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  row: { gap: 3, borderTopColor: COLORS.border, borderTopWidth: 1, paddingTop: 9 },
  historyRow: {
    gap: 2,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 8,
  },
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
