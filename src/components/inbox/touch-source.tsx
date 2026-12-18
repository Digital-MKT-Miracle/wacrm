"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Megaphone } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** conversation_touches.source_channel values (CHECK constraint). */
export const SOURCE_CHANNELS = [
  "meta_ctwa",
  "meta_form",
  "google",
  "youtube",
  "tiktok",
  "instagram",
  "linktree",
  "kol",
  "organic",
  "walk_in",
  "referral",
  "other",
] as const;

interface Touch {
  id: string;
  source_level: string;
  source_channel: string | null;
  campaign_codes: { code: string } | null;
}

/**
 * Source of the conversation's current touch (one "chat"), for the
 * thread header. Agents can set the channel by hand for walk-ins and
 * calls; doing so on an `unknown` touch marks it `self_reported`.
 * `refreshKey` changes on each new message, since an inbound can open
 * a new touch.
 */
export function TouchSource({
  conversationId,
  refreshKey,
}: {
  conversationId: string;
  refreshKey?: string;
}) {
  const t = useTranslations("TouchSource");
  const { canSendMessages } = useAuth();
  const [touch, setTouch] = useState<Touch | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase
      .from("conversations")
      .select("current_touch_id")
      .eq("id", conversationId)
      .single()
      .then(async ({ data }) => {
        const touchId = data?.current_touch_id;
        if (!touchId) return !cancelled && setTouch(null);
        const { data: row } = await supabase
          .from("conversation_touches")
          .select("id, source_level, source_channel, campaign_codes(code)")
          .eq("id", touchId)
          .single();
        if (!cancelled) setTouch((row as unknown as Touch) ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, refreshKey]);

  if (!touch) return null;

  async function setChannel(channel: string) {
    if (!touch) return;
    const prev = touch;
    const patch = {
      source_channel: channel,
      ...(touch.source_level === "unknown" ? { source_level: "self_reported" } : {}),
    };
    setTouch({ ...touch, ...patch });
    const { error } = await createClient()
      .from("conversation_touches")
      .update(patch)
      .eq("id", touch.id);
    if (error) {
      setTouch(prev);
      toast.error(t("updateFailed"));
    }
  }

  const code = touch.campaign_codes?.code;
  const label = touch.source_channel ? t(`channel.${touch.source_channel}`) : t("unknownSource");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!canSendMessages}
        className={cn(
          "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md whitespace-nowrap hover:bg-muted",
          touch.source_channel ? "text-primary" : "text-muted-foreground",
        )}
        aria-label={t("label")}
        title={`${t(`level.${touch.source_level}`)}${code ? ` · ${code}` : ""}`}
      >
        <Megaphone className="h-3 w-3" />
        <span className="hidden sm:inline">
          {label}
          {code ? ` · ${code}` : ""}
        </span>
        <ChevronDown className="h-3 w-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 min-w-56 overflow-y-auto border-border bg-popover">
        {/* base-ui throws when a GroupLabel renders outside a Menu.Group. */}
        <DropdownMenuGroup>
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t(`level.${touch.source_level}`)}
          {code ? ` · ${code}` : ""}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-border" />
        {SOURCE_CHANNELS.map((c) => (
          <DropdownMenuItem
            key={c}
            onClick={() => setChannel(c)}
            className={cn("text-sm", c === touch.source_channel ? "text-primary" : "text-popover-foreground")}
          >
            <span className="flex-1">{t(`channel.${c}`)}</span>
            {c === touch.source_channel && <Check className="ml-2 h-3 w-3" />}
          </DropdownMenuItem>
        ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
