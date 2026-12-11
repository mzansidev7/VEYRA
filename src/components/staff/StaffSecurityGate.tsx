import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SvgXml } from 'react-native-svg'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  recordMyStaffAuthSession,
  recordMyStaffSecurityEvent,
} from '../../data/staffSecurity'
import { getMyStaffAccess } from '../../data/staffSystem'
import { isMfaTestingIssuer } from '../../auth/staffMfaTesting'
import { supabaseClient, supabaseEnvironment } from '../../lib/supabaseClient'
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from './staffTheme'

type PendingFactor = { id: string; secret: string; qrCode: string }
type GateState = 'loading' | 'enrollment' | 'challenge' | 'ready' | 'error'

export function StaffSecurityGate({
  children,
  onSignOut,
}: {
  children: ReactNode
  onSignOut: () => void
}) {
  const [gateState, setGateState] = useState<GateState>('loading')
  const [pendingFactor, setPendingFactor] = useState<PendingFactor | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = useRef(true)

  const checkSecurity = useCallback(async () => {
    if (!supabaseClient) {
      setGateState('error')
      setError('Staff security is not configured.')
      return
    }
    setGateState('loading')
    setError(null)
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabaseClient.auth.getSession()
      if (sessionError) throw sessionError
      if (!session) throw new Error('Your staff session could not be verified.')

      if (isMfaTestingIssuer(session.access_token, supabaseEnvironment)) {
        const { permissions } = await getMyStaffAccess()
        if (!permissions.includes('dashboard.view')) {
          throw new Error('Active staff access is required.')
        }
        if (active.current) setGateState('ready')
        return
      }

      const { data: factors, error: factorError } =
        await supabaseClient.auth.mfa.listFactors()
      if (factorError) throw factorError
      const verifiedFactor = factors.totp.find(
        (factor) => factor.status === 'verified',
      )
      if (!verifiedFactor) {
        if (active.current) setGateState('enrollment')
        return
      }

      const { data: assurance, error: assuranceError } =
        await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel()
      if (assuranceError) throw assuranceError
      if (assurance.currentLevel !== 'aal2') {
        if (active.current) setGateState('challenge')
        return
      }

      await recordMyStaffAuthSession()
      if (active.current) setGateState('ready')
    } catch (requestError) {
      if (!active.current) return
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Staff security could not be verified.',
      )
      setGateState('error')
    }
  }, [])

  useEffect(() => {
    active.current = true
    void checkSecurity()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkSecurity()
    })
    return () => {
      active.current = false
      subscription.remove()
    }
  }, [checkSecurity])

  async function beginEnrollment() {
    if (!supabaseClient) {
      setError('Staff security is not configured.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { data, error: enrollError } = await supabaseClient.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'VEYRA staff authenticator',
      })
      if (enrollError) throw enrollError
      if (data.type !== 'totp') {
        throw new Error('The authenticator setup response was invalid.')
      }
      setPendingFactor({
        id: data.id,
        secret: data.totp.secret,
        qrCode: data.totp.qr_code,
      })
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Authenticator setup could not be started.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode() {
    if (!supabaseClient) {
      setError('Staff security is not configured.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      let factorId = pendingFactor?.id
      if (!factorId) {
        const { data, error: factorError } =
          await supabaseClient.auth.mfa.listFactors()
        if (factorError) throw factorError
        factorId = data.totp.find((factor) => factor.status === 'verified')?.id
      }
      if (!factorId) {
        throw new Error('Start authenticator setup before entering a code.')
      }
      const cleanCode = code.replace(/\s/g, '')
      if (pendingFactor) {
        const { data: challenge, error: challengeError } =
          await supabaseClient.auth.mfa.challenge({ factorId })
        if (challengeError) throw challengeError
        const { error: verifyError } = await supabaseClient.auth.mfa.verify({
          factorId,
          challengeId: challenge.id,
          code: cleanCode,
        })
        if (verifyError) throw verifyError
      } else {
        const { error: verifyError } =
          await supabaseClient.auth.mfa.challengeAndVerify({
            factorId,
            code: cleanCode,
          })
        if (verifyError) throw verifyError
      }

      await recordMyStaffSecurityEvent(
        gateState === 'enrollment'
          ? 'staff.mfa.enrolled'
          : 'staff.mfa.challenge.succeeded',
      )
      setPendingFactor(null)
      setCode('')
      await checkSecurity()
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'The authenticator code could not be verified.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (gateState === 'ready') return children

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>VEYRA STAFF SECURITY</Text>
          <Text style={styles.title}>
            {gateState === 'enrollment'
              ? 'Set up two-factor authentication'
              : gateState === 'challenge'
                ? 'Verify your identity'
                : gateState === 'error'
                  ? 'Staff access is protected'
                  : 'Checking staff security…'}
          </Text>
          <Text style={styles.body}>
            {gateState === 'enrollment'
              ? 'Every staff account must use an authenticator app before staff tools are available.'
              : gateState === 'challenge'
                ? 'Enter the current code from your VEYRA staff authenticator app to continue.'
                : gateState === 'error'
                  ? 'We could not verify your security status. Retry before using staff tools.'
                  : 'Verifying your authenticator and session.'}
          </Text>

          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}

          {gateState === 'loading' ? (
            <ActivityIndicator color={COLORS.accent} />
          ) : gateState === 'error' ? (
            <ActionButton label="Retry" onPress={() => void checkSecurity()} />
          ) : gateState === 'enrollment' && !pendingFactor ? (
            <ActionButton
              disabled={busy}
              label={busy ? 'Preparing authenticator…' : 'Set up authenticator'}
              onPress={() => void beginEnrollment()}
            />
          ) : null}

          {pendingFactor ? (
            <View style={styles.setupKey}>
              <Text style={styles.setupLabel}>
                Scan this QR code with your authenticator app:
              </Text>
              <View style={styles.qrCode}>
                <SvgXml
                  accessibilityLabel="Authenticator setup QR code"
                  height={220}
                  width={220}
                  xml={pendingFactor.qrCode.replace(
                    /^data:image\/svg\+xml;utf-8,/,
                    '',
                  )}
                />
              </View>
              <Text style={styles.setupLabel}>
                Or enter this setup key manually:
              </Text>
              <Text selectable style={styles.secret}>{pendingFactor.secret}</Text>
            </View>
          ) : null}

          {(gateState === 'challenge' || pendingFactor) && (
            <View style={styles.codeForm}>
              <Text style={styles.setupLabel}>Authenticator code</Text>
              <TextInput
                accessibilityLabel="Authenticator code"
                autoComplete="one-time-code"
                autoCapitalize="none"
                keyboardType="number-pad"
                maxLength={8}
                onChangeText={setCode}
                placeholder="000000"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={code}
              />
              <ActionButton
                disabled={busy || code.replace(/\s/g, '').length < 6}
                label={busy ? 'Verifying…' : 'Verify and continue'}
                onPress={() => void verifyCode()}
              />
            </View>
          )}

          <Pressable accessibilityRole="button" onPress={onSignOut} style={styles.signOut}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

function ActionButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: {
    gap: 14,
    padding: 20,
    borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  eyebrow: { color: COLORS.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.6 },
  title: { color: COLORS.text, fontSize: 23, fontWeight: '800' },
  body: { color: COLORS.muted, fontSize: 13, lineHeight: 20 },
  error: {
    padding: 11,
    borderRadius: 10,
    backgroundColor: '#fce8e7',
    color: '#8a2923',
    fontSize: 12,
    lineHeight: 18,
  },
  setupKey: { alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 10, backgroundColor: COLORS.cardRaised },
  setupLabel: { color: COLORS.text, fontSize: 12, fontWeight: '700' },
  qrCode: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    padding: 8,
  },
  secret: { color: COLORS.text, fontSize: 16, fontWeight: '800', letterSpacing: 1 },
  codeForm: { gap: 9 },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    color: COLORS.text,
    backgroundColor: COLORS.background,
    textAlign: 'center',
    fontSize: 18,
    letterSpacing: 5,
  },
  button: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 14,
  },
  buttonText: { color: COLORS.background, fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.5 },
  signOut: { alignSelf: 'flex-start', paddingVertical: 6 },
  signOutText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
})
