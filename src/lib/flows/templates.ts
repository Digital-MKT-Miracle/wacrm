/**
 * Starter flow templates.
 *
 * Three pre-canned flows users can clone with one click instead of
 * building from scratch. Each template is a plain JS object describing
 * the same shape `/api/flows` PUT accepts — name, trigger config,
 * entry_node_id, fallback_policy, nodes[] — keyed by a stable
 * `slug`.
 *
 * The clone path (`/api/flows` POST with `template_slug`) creates a
 * NEW flow_row + flow_nodes rows for the user. `node_key`s are kept
 * verbatim (they're stable strings, not UUIDs, so cloning never
 * needs to rewrite edge references).
 *
 * Choosing a single static module over a DB-backed gallery for v1
 * because: (a) the set is small and changes with code releases, not
 * data; (b) keeps templates portable across self-hosted instances
 * without migrations; (c) editing in source is the lowest-friction
 * way to add the next template.
 */

import type {
  CollectInputNodeConfig,
  ConditionNodeConfig,
  HandoffNodeConfig,
  KeywordTriggerConfig,
  SendButtonsNodeConfig,
  SendListNodeConfig,
  SendMessageNodeConfig,
  StartNodeConfig,
} from "./types";
import { getT } from "@/lib/i18n/translate";

export type FlowTemplateNodeType =
  | "start"
  | "send_message"
  | "send_buttons"
  | "send_list"
  | "collect_input"
  | "condition"
  | "set_tag"
  | "handoff"
  | "end";

export interface FlowTemplateNode {
  node_key: string;
  node_type: FlowTemplateNodeType;
  config:
    | StartNodeConfig
    | SendMessageNodeConfig
    | SendButtonsNodeConfig
    | SendListNodeConfig
    | CollectInputNodeConfig
    | ConditionNodeConfig
    | HandoffNodeConfig
    | Record<string, unknown>;
}

export interface FlowTemplate {
  slug: string;
  name: string;
  description: string;
  /** Used by the gallery to surface a relevant icon. lucide-react name. */
  icon: "MessageSquare" | "HelpCircle" | "UserPlus";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: KeywordTriggerConfig | Record<string, unknown>;
  entry_node_id: string;
  nodes: FlowTemplateNode[];
}

const t = getT("StarterFlows");

/** Comma-separated keyword list from the catalogue → trimmed array. */
function keywords(key: string): string[] {
  return t(key)
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

// ============================================================
// 1. Welcome menu — the example from the owner's brief
// ============================================================
const WELCOME_MENU: FlowTemplate = {
  slug: "welcome_menu",
  name: t("welcome_menu.name"),
  description: t("welcome_menu.description"),
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: { keywords: keywords("welcome_menu.keywords"), match_type: "contains" },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "welcome" },
    },
    {
      node_key: "welcome",
      node_type: "send_buttons",
      config: {
        text: t("welcome_menu.text"),
        footer_text: t("welcome_menu.footer"),
        buttons: [
          {
            reply_id: "existing",
            title: t("welcome_menu.existingButton"),
            next_node_key: "existing_handoff",
          },
          {
            reply_id: "new",
            title: t("welcome_menu.newButton"),
            next_node_key: "new_handoff",
          },
        ],
      } as SendButtonsNodeConfig,
    },
    {
      node_key: "existing_handoff",
      node_type: "handoff",
      config: {
        note: t("welcome_menu.existingNote"),
      } as HandoffNodeConfig,
    },
    {
      node_key: "new_handoff",
      node_type: "handoff",
      config: {
        note: t("welcome_menu.newNote"),
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// 2. FAQ bot — list-message answers, fully automated
// ============================================================
const FAQ_BOT: FlowTemplate = {
  slug: "faq_bot",
  name: t("faq_bot.name"),
  description: t("faq_bot.description"),
  icon: "HelpCircle",
  trigger_type: "keyword",
  trigger_config: {
    keywords: keywords("faq_bot.keywords"),
    match_type: "contains",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "topics" },
    },
    {
      node_key: "topics",
      node_type: "send_list",
      config: {
        text: t("faq_bot.text"),
        button_label: t("faq_bot.buttonLabel"),
        sections: [
          {
            title: t("faq_bot.commonSection"),
            rows: [
              {
                reply_id: "hours",
                title: t("faq_bot.hoursRow"),
                next_node_key: "answer_hours",
              },
              {
                reply_id: "pricing",
                title: t("faq_bot.pricingRow"),
                next_node_key: "answer_pricing",
              },
              {
                reply_id: "refunds",
                title: t("faq_bot.refundsRow"),
                next_node_key: "answer_refunds",
              },
            ],
          },
          {
            title: t("faq_bot.otherSection"),
            rows: [
              {
                reply_id: "human",
                title: t("faq_bot.humanRow"),
                next_node_key: "human_handoff",
              },
            ],
          },
        ],
      } as SendListNodeConfig,
    },
    {
      node_key: "answer_hours",
      node_type: "send_message",
      config: {
        text: t("faq_bot.hoursAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "answer_pricing",
      node_type: "send_message",
      config: {
        text: t("faq_bot.pricingAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "answer_refunds",
      node_type: "send_message",
      config: {
        text: t("faq_bot.refundsAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "human_handoff",
      node_type: "handoff",
      config: {
        note: t("faq_bot.humanNote"),
      } as HandoffNodeConfig,
    },
    {
      node_key: "end",
      node_type: "end",
      config: {},
    },
  ],
};

// ============================================================
// 3. Lead capture — collect_input chain, ends in a handoff
// ============================================================
const LEAD_CAPTURE: FlowTemplate = {
  slug: "lead_capture",
  name: t("lead_capture.name"),
  description: t("lead_capture.description"),
  icon: "UserPlus",
  trigger_type: "first_inbound_message",
  trigger_config: {},
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "intro" },
    },
    {
      node_key: "intro",
      node_type: "send_message",
      config: {
        text: t("lead_capture.intro"),
        next_node_key: "ask_name",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "ask_name",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askName"),
        var_key: "name",
        next_node_key: "ask_email",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_email",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askEmail", { name: "{{vars.name}}" }),
        var_key: "email",
        next_node_key: "ask_company",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_company",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askCompany"),
        var_key: "company",
        next_node_key: "handoff",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: {
        note: t("lead_capture.handoffNote", {
          name: "{{vars.name}}",
          email: "{{vars.email}}",
          company: "{{vars.company}}",
        }),
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// 4. Source question — clinic pack 5.1. Asked on every new chat whose
//    source is unknown; the answer is saved on the chat's touch.
//    reply_id `source:<channel>` is what source-question.ts reads, so
//    each row maps to a conversation_touches.source_channel value.
//    The customer-facing text is the pack's Indonesian wording.
// ============================================================
const SOURCE_ROWS: Array<[title: string, channel: string]> = [
  // No ad referral reached us, so an Instagram answer is counted as organic.
  ["Instagram", "organic"],
  ["TikTok", "tiktok"],
  ["Google", "google"],
  ["YouTube", "youtube"],
  ["Teman / keluarga", "referral"],
  ["Influencer", "kol"],
  ["Lainnya", "other"],
];

const SOURCE_QUESTION: FlowTemplate = {
  slug: "source_question",
  name: t("source_question.name"),
  description: t("source_question.description"),
  icon: "HelpCircle",
  trigger_type: "first_inbound_message",
  trigger_config: { unknown_source: true },
  entry_node_id: "start",
  nodes: [
    { node_key: "start", node_type: "start", config: { next_node_key: "ask" } },
    {
      node_key: "ask",
      node_type: "send_list",
      config: {
        text: "Boleh tahu Kakak tahu promo ini dari mana?",
        button_label: "Pilih jawaban",
        sections: [
          {
            rows: SOURCE_ROWS.map(([title, channel]) => ({
              reply_id: `source:${channel}`,
              title,
              next_node_key: "end",
            })),
          },
        ],
      } as SendListNodeConfig,
    },
    { node_key: "end", node_type: "end", config: {} },
  ],
};

// ============================================================
// 5. Miracle new chat — every new chat touch. Unknown source (the
//    customer deleted the ad wording) → source question; then treatment
//    interest (saved as a contact tag) → branch (skipped when the chat
//    already has one) → hand-off to that branch's CRO, online first and
//    fewest open chats. Branch rows use the account's branch codes
//    (Settings → Cabang); corporate / JKT-ALL are left out on purpose.
// ============================================================
const TREATMENT_ROWS: Array<[title: string, description?: string]> = [
  ["Acne & facial"],
  ["Laser & pigmentasi"],
  ["Botox & filler", "Anti-aging"],
  ["Body contouring"],
  ["Hair removal"],
  ["Skin booster"],
  ["Konsultasi dokter"],
  ["Lainnya"],
];

const REGIONS: Array<{
  key: string;
  title: string;
  branches: Array<[title: string, code: string]>;
}> = [
  {
    key: "jkt",
    title: "Jakarta",
    branches: [
      ["Kelapa Gading", "jkt-kg"],
      ["Kota Kasablanka", "jkt-kk"],
      ["Taman Anggrek", "JKT-MTA"],
    ],
  },
  {
    key: "sby",
    title: "Surabaya",
    branches: [
      ["Citraland", "SBY-CL"],
      ["Kertajaya", "SBY-KI"],
      ["Thamrin", "SBY-THAMRIN"],
      ["Tunjungan Plaza", "sby-tp"],
    ],
  },
  {
    key: "other",
    title: "Kota lain",
    branches: [
      ["Balikpapan", "BPN"],
      ["Denpasar", "rn"],
      ["Makassar", "UPG"],
      ["Malang", "MLG"],
      ["Manado", "mnd"],
      ["Medan", "MDN"],
      ["Semarang", "SMG"],
      ["Yogyakarta", "ygk"],
    ],
  },
];

const MIRACLE_NEW_CHAT: FlowTemplate = {
  slug: "miracle_new_chat",
  name: t("miracle_new_chat.name"),
  description: t("miracle_new_chat.description"),
  icon: "UserPlus",
  trigger_type: "first_inbound_message",
  trigger_config: { new_touch: true },
  entry_node_id: "start",
  nodes: [
    { node_key: "start", node_type: "start", config: { next_node_key: "check_source" } },
    {
      node_key: "check_source",
      node_type: "condition",
      config: {
        subject: "var",
        subject_key: "source_level",
        operator: "equals",
        value: "unknown",
        true_next: "ask_source",
        false_next: "ask_treatment",
      } as ConditionNodeConfig,
    },
    {
      node_key: "ask_source",
      node_type: "send_list",
      config: {
        text: "Halo Kak, terima kasih sudah menghubungi Miracle! Boleh tahu Kakak tahu promo ini dari mana?",
        button_label: "Pilih jawaban",
        sections: [
          {
            rows: SOURCE_ROWS.map(([title, channel]) => ({
              reply_id: `source:${channel}`,
              title,
              next_node_key: "ask_treatment",
            })),
          },
        ],
      } as SendListNodeConfig,
    },
    {
      node_key: "ask_treatment",
      node_type: "send_list",
      config: {
        text: "Kakak tertarik dengan perawatan apa?",
        button_label: "Pilih perawatan",
        sections: [
          {
            rows: TREATMENT_ROWS.map(([title, description]) => ({
              reply_id: `tag:Minat: ${title}`,
              title,
              ...(description ? { description } : {}),
              next_node_key: "check_branch",
            })),
          },
        ],
      } as SendListNodeConfig,
    },
    {
      node_key: "check_branch",
      node_type: "condition",
      config: {
        subject: "var",
        subject_key: "branch_code",
        operator: "present",
        true_next: "thanks",
        false_next: "ask_region",
      } as ConditionNodeConfig,
    },
    {
      node_key: "ask_region",
      node_type: "send_buttons",
      config: {
        text: "Kakak ingin datang ke klinik Miracle di kota mana?",
        buttons: REGIONS.map((r) => ({
          reply_id: `region:${r.key}`,
          title: r.title,
          next_node_key: `ask_branch_${r.key}`,
        })),
      } as SendButtonsNodeConfig,
    },
    ...REGIONS.map(
      (r): FlowTemplateNode => ({
        node_key: `ask_branch_${r.key}`,
        node_type: "send_list",
        config: {
          text: "Pilih cabang Miracle terdekat:",
          button_label: "Pilih cabang",
          sections: [
            {
              rows: r.branches.map(([title, code]) => ({
                reply_id: `branch:${code}`,
                title,
                next_node_key: "thanks",
              })),
            },
          ],
        } as SendListNodeConfig,
      }),
    ),
    {
      node_key: "thanks",
      node_type: "send_message",
      config: {
        text: "Terima kasih Kak! CRO Miracle akan segera membalas chat Kakak di sini.",
        next_node_key: "handoff",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: {
        assign_to_branch: true,
        note: "Chat baru — diserahkan ke CRO cabang.",
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// Registry
// ============================================================

const TEMPLATES: Record<string, FlowTemplate> = {
  welcome_menu: WELCOME_MENU,
  faq_bot: FAQ_BOT,
  lead_capture: LEAD_CAPTURE,
  source_question: SOURCE_QUESTION,
  miracle_new_chat: MIRACLE_NEW_CHAT,
};

export function getFlowTemplate(slug: string): FlowTemplate | null {
  return TEMPLATES[slug] ?? null;
}

export function listFlowTemplates(): FlowTemplate[] {
  return Object.values(TEMPLATES);
}
