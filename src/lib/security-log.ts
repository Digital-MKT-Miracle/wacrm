import { supabaseAdmin } from '@/lib/flows/admin-client'
import { checkRateLimit } from '@/lib/rate-limit'

export type SecurityEventKind =
  | 'webhook_bad_signature'
  | 'api_key_rejected'
  | 'cron_bad_secret'
  | 'role_denied'
  | 'rate_limited'

interface SecurityEvent {
  ip?: string
  userId?: string
  accountId?: string
  detail?: string
}

const PER_SOURCE = { limit: 5, windowMs: 60_000 }

/**
 * Record suspicious activity in `security_events`. Never throws. Never
 * pass secrets, tokens or message content in `detail`.
 */
export async function logSecurityEvent(
  kind: SecurityEventKind,
  { ip, userId, accountId, detail }: SecurityEvent,
): Promise<void> {
  try {
    // Capped per source so an attacker can't use the log to fill the database.
    if (!checkRateLimit(`seclog:${kind}:${ip ?? userId ?? detail}`, PER_SOURCE).success) return
    console.warn('[security]', kind, { ip, userId, accountId, detail })
    const { error } = await supabaseAdmin().from('security_events').insert({
      kind,
      ip: ip ?? null,
      user_id: userId ?? null,
      account_id: accountId ?? null,
      detail: detail?.slice(0, 200) ?? null,
    })
    if (error) console.error('[security] event not saved:', error.message)
  } catch (err) {
    console.error('[security] event not saved:', err)
  }
}
