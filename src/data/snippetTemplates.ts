import type { BlockType, ScriptBlock } from '../types/scripty';
import { buildInlineBadgeHtml, BUILTIN_SCRIPT_BADGES } from '../utils/badges';
import { createId } from '../utils/metrics';

export interface SceneSnippetTemplate {
  id: 'youtube-long' | 'shorts-reels' | 'hook' | 'sponsor-segment' | 'cta';
  label: string;
  shortDesc: string;
  keywords: string;
  blocks: Array<{
    type: BlockType;
    label?: string;
    content: string;
    htmlContent?: string;
    calloutIcon?: string;
    listItems?: Array<{
      content: string;
      htmlContent?: string;
      checked?: boolean;
    }>;
  }>;
}

const badgeById = new Map(BUILTIN_SCRIPT_BADGES.map((b) => [b.id, b]));
const inlineTag = (id: 'broll' | 'cut' | 'sfx' | 'screen'): string => {
  const b = badgeById.get(id);
  return b ? buildInlineBadgeHtml(b) : '';
};

export const SCENE_SNIPPET_TEMPLATES: SceneSnippetTemplate[] = [
  {
    id: 'youtube-long',
    label: 'YouTube Long',
    shortDesc: 'Hook, Intro, 3 Core Beats & Outro CTA',
    keywords: 'youtube long form video full structure outline scene segment',
    blocks: [
      {
        type: 'heading2',
        content: 'Cold Open / Hook (0:00 – 0:25)',
        htmlContent: `${inlineTag('cut')} Cold Open / Hook (0:00 – 0:25)`,
      },
      {
        type: 'paragraph',
        content: 'Open directly with the central tension or high-stakes question before introducing yourself.',
        htmlContent: `${inlineTag('broll')} Open directly with the central tension or high-stakes question before introducing yourself.`,
      },
      {
        type: 'heading3',
        content: 'Context & Setup',
      },
      {
        type: 'paragraph',
        content: 'Set the premise clearly in 2–3 tight sentences so new viewers have immediate context.',
      },
      {
        type: 'heading3',
        content: 'Main Story / Key Beats',
      },
      {
        type: 'bullet-list',
        content:
          'Beat 1 — Establish the initial conflict or turning point.\nBeat 2 — Escalate the stakes with a visual or sound shift.\nBeat 3 — Deliver the payoff or hidden reveal.',
        listItems: [
          {
            content: 'Beat 1 — Establish the initial conflict or turning point.',
          },
          {
            content: 'Beat 2 — Escalate the stakes with a visual or sound shift.',
            htmlContent: `Beat 2 — Escalate the stakes with a visual or sound shift. ${inlineTag('sfx')}`,
          },
          {
            content: 'Beat 3 — Deliver the payoff or hidden reveal.',
          },
        ],
      },
      {
        type: 'heading3',
        content: 'Closing Takeaway & Next Watch CTA',
      },
      {
        type: 'paragraph',
        content: 'Land on the emotional or practical insight, then bridge naturally to the next video.',
      },
    ],
  },
  {
    id: 'shorts-reels',
    label: 'Shorts / Reels',
    shortDesc: 'Vertical 45s fast-paced script segment',
    keywords: 'shorts reels tiktok vertical fast 60s scene',
    blocks: [
      {
        type: 'heading2',
        content: 'Vertical Short (0:00 – 0:45)',
      },
      {
        type: 'callout',
        calloutIcon: 'zap',
        content: 'Pattern-interrupt hook: state the surprising outcome in the very first 2 seconds.',
        htmlContent: `${inlineTag('broll')} ${inlineTag('sfx')} Pattern-interrupt hook: state the surprising outcome in the very first 2 seconds.`,
      },
      {
        type: 'paragraph',
        content: 'Rapid setup — keep every sentence under 12 words with a clean visual change every 2–3 seconds.',
        htmlContent: `Rapid setup — keep every sentence under 12 words with a clean visual change every 2–3 seconds. ${inlineTag('cut')}`,
      },
      {
        type: 'paragraph',
        content: 'Payoff punchline & loopable closing thought.',
      },
    ],
  },
  {
    id: 'hook',
    label: 'Hook',
    shortDesc: 'High-retention 15-second opener segment',
    keywords: 'hook opener cold open retention intro scene',
    blocks: [
      {
        type: 'callout',
        calloutIcon: 'zap',
        content: 'Hook Line: What if everything you believed about this scene happened for the opposite reason?',
        htmlContent: `${inlineTag('broll')} ${inlineTag('sfx')} Hook Line: What if everything you believed about this scene happened for the opposite reason?`,
      },
      {
        type: 'paragraph',
        content: 'Stakes / Curiosity Gap: Show the visual proof on screen within 3 seconds while withholding the twist.',
        htmlContent: `${inlineTag('screen')} Stakes / Curiosity Gap: Show the visual proof on screen within 3 seconds while withholding the twist.`,
      },
    ],
  },
  {
    id: 'sponsor-segment',
    label: 'Sponsor Segment',
    shortDesc: 'Natural transition, pitch, offer & bridge back',
    keywords: 'sponsor ad segment integration read brand scene',
    blocks: [
      {
        type: 'heading3',
        content: 'Sponsor Integration',
        htmlContent: `${inlineTag('cut')} Sponsor Integration`,
      },
      {
        type: 'paragraph',
        content: 'Natural Bridge: Connect the previous story problem directly to why today’s sponsor helps.',
      },
      {
        type: 'callout',
        calloutIcon: 'pin',
        content: 'Key Talking Points: Core benefit · Personal example · Promo code / link in description.',
        htmlContent: `${inlineTag('screen')} Key Talking Points: Core benefit · Personal example · Promo code / link in description.`,
      },
      {
        type: 'paragraph',
        content: 'Smooth Return: Thanks again to our partner for sponsoring this episode—now back to what happened next.',
      },
    ],
  },
  {
    id: 'cta',
    label: 'CTA',
    shortDesc: 'Subscribe, comment prompt & next-video bridge',
    keywords: 'cta call to action subscribe outro comment next video scene',
    blocks: [
      {
        type: 'callout',
        calloutIcon: 'clapperboard',
        content: 'Question CTA: Let me know in the comments which clue caught you off guard first.',
        htmlContent: `${inlineTag('screen')} Question CTA: Let me know in the comments which clue caught you off guard first.`,
      },
      {
        type: 'paragraph',
        content: 'If you enjoyed this breakdown, watch this story next — it connects directly to today’s ending.',
      },
    ],
  },
];

export function instantiateSceneSnippetBlocks(snippet: SceneSnippetTemplate): ScriptBlock[] {
  return snippet.blocks.map((draft) => ({
    id: createId('blk'),
    type: draft.type,
    content: draft.content,
    ...(draft.htmlContent ? { htmlContent: draft.htmlContent } : {}),
    ...(draft.label ? { label: draft.label } : {}),
    ...(draft.calloutIcon ? { calloutIcon: draft.calloutIcon } : {}),
    ...(draft.listItems
      ? {
          listItems: draft.listItems.map((it) => ({
            id: createId('li'),
            content: it.content,
            ...(it.htmlContent ? { htmlContent: it.htmlContent } : {}),
            ...(typeof it.checked === 'boolean' ? { checked: it.checked } : {}),
          })),
        }
      : {}),
  }));
}
