import { supabaseAdmin } from '@/lib/flows/admin-client'
import { checkRateLimit, type RateLimitOptions, type RateLimitResult } from '@/lib/rate-limit'
import { logSecurityEvent } from '@/lib/security-log'

/**
 * `checkRateLimit` backed by the database, so the budget holds across
 * serverless instances. For public routes and ones that cost money. The
 * in-memory limit runs first and stays in force if the database fails.
 */
export async function checkSharedRateLimit(
  key: string,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  let result = checkRateLimit(key, options)
  if (result.success) {
    try {
      const { data, error } = await supabaseAdmin()
        .rpc('hit_rate_limit', { p_key: key, p_window_ms: options.windowMs })
        .single<{ hits: number; resets_at: string }>()
      if (error) throw error
      result = {
        success: data.hits <= options.limit,
        remaining: Math.max(0, options.limit - data.hits),
        reset: Date.parse(data.resets_at),
        limit: options.limit,
      }
    } catch (err) {
      console.error('[rate-limit] shared check failed, using the local limit:', err)
    }
  }
  if (!result.success) await logSecurityEvent('rate_limited', { detail: key })
  return result
}
