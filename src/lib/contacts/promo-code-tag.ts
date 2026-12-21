import type { SupabaseClient } from '@supabase/supabase-js'
import { addContactTagAndDispatch } from './tag-events'

/** Promo code in a click-to-WhatsApp prefill, e.g. "... - MAC Medan [US60]". */
const PROMO_CODE = /\[([A-Za-z0-9]{1,15})\]/

export function extractPromoCode(text: string | null | undefined): string | null {
  const m = text?.match(PROMO_CODE)
  return m ? m[1].toUpperCase() : null
}

/**
 * Tags the contact `promo-<CODE>` (creating the tag on first use) when an
 * ad chat's opening message carries a promo code. Best-effort: never throws.
 */
export async function tagPromoCode(
  db: SupabaseClient,
  args: {
    accountId: string
    contactId: string
    conversationId: string
    ownerUserId: string
    text: string | null | undefined
  },
): Promise<string | null> {
  const code = extractPromoCode(args.text)
  if (!code) return null
  const name = `promo-${code}`
  try {
    const { data: existing } = await db
      .from('tags')
      .select('id')
      .eq('account_id', args.accountId)
      .eq('name', name)
      .limit(1)
      .maybeSingle()
    let tagId = (existing?.id as string | undefined) ?? null
    if (!tagId) {
      // shortcut: no unique index on tag names, so two first-ever ad chats with a new code at the same instant could create two tags; add one if it shows up.
      const { data: created, error } = await db
        .from('tags')
        .insert({ account_id: args.accountId, user_id: args.ownerUserId, name, color: '#0ea5e9' })
        .select('id')
        .single()
      if (error) throw error
      tagId = created.id as string
    }
    await addContactTagAndDispatch({
      db,
      accountId: args.accountId,
      contactId: args.contactId,
      tagId,
      context: { conversation_id: args.conversationId },
    })
    return name
  } catch (err) {
    console.error('[webhook] promo code tag failed:', err instanceof Error ? err.message : err)
    return null
  }
}
