'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export interface AccountTag {
  id: string;
  name: string;
  color?: string;
}

// One fetch shared by every node card on the canvas.
// shortcut: tags created in another tab show after a page reload, add invalidation if that bites.
let cached: Promise<AccountTag[]> | null = null;

function loadTags(): Promise<AccountTag[]> {
  cached ??= (async () => {
    const { data, error } = await createClient()
      .from('tags')
      .select('id, name, color')
      .order('name');
    if (error) {
      cached = null;
      return [];
    }
    return (data ?? []) as AccountTag[];
  })();
  return cached;
}

/** The account's tags (RLS-scoped), for flow tag pickers and node summaries. */
export function useAccountTags(): AccountTag[] {
  const [tags, setTags] = useState<AccountTag[]>([]);
  useEffect(() => {
    let cancelled = false;
    loadTags().then((t) => {
      if (!cancelled) setTags(t);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return tags;
}

/** id → name lookup for summarizeNode. */
export function useTagNames(): Record<string, string> {
  const tags = useAccountTags();
  return Object.fromEntries(tags.map((t) => [t.id, t.name]));
}
