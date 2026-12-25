import type { BlockType, ScriptBlock } from '../types/scripty';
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
    calloutIcon?: string;
    badges?: string[];
  }>;
}

export const SCENE_SNIPPET_TEMPLATES: SceneSnippetTemplate[] = [
  {
    id: 'youtube-long',
    label: 'YouTube Long',
    shortDesc: 'Hook, Intro, 3 Core Beats & Outro CTA',
    keywords: 'youtube long form video full structure outline',
    blocks: [
      {
        type: 'heading2',
        content: 'Cold Open / Hook (0:00 – 0:25)',
        badges: ['cut'],
      },
      {
        type: 'paragraph',
        content: 'Open directly with the central tension or high-stakes question before introducing yourself.',
        badges: ['broll'],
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
        content: 'Beat 1 — Establish the initial conflict or turning point.',
      },
      {
        type: 'bullet-list',
        content: 'Beat 2 — Escalate the stakes with a visual or sound shift.',
        badges: ['sfx'],
      },
      {
        type: 'bullet-list',
        content: 'Beat 3 — Deliver the payoff or hidden reveal.',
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
    shortDesc: 'Vertical 45s fast-paced script structure',
    keywords: 'shorts reels tiktok vertical fast 60s',
    blocks: [
      {
        type: 'heading2',
        content: 'Vertical Short (0:00 – 0:45)',
      },
      {
        type: 'callout',
        calloutIcon: '⚡',
        content: 'Pattern-interrupt hook: state the surprising outcome in the very first 2 seconds.',
        badges: ['broll', 'sfx'],
      },
      {
        type: 'paragraph',
        content: 'Rapid setup — keep every sentence under 12 words with a clean visual change every 2–3 seconds.',
        badges: ['cut'],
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
    shortDesc: 'High-retention 15-second opener',
    keywords: 'hook opener cold open retention intro',
    blocks: [
      {
        type: 'callout',
        calloutIcon: '⚡',
        content: 'Hook Line: What if everything you believed about this scene happened for the opposite reason?',
        badges: ['broll', 'sfx'],
      },
      {
        type: 'paragraph',
        content: 'Stakes / Curiosity Gap: Show the visual proof on screen within 3 seconds while withholding the twist.',
        badges: ['screen'],
      },
    ],
  },
  {
    id: 'sponsor-segment',
    label: 'Sponsor Segment',
    shortDesc: 'Natural transition, pitch, offer & bridge back',
    keywords: 'sponsor ad segment integration read brand',
    blocks: [
      {
        type: 'heading3',
        content: 'Sponsor Integration',
        badges: ['cut'],
      },
      {
        type: 'paragraph',
        content: 'Natural Bridge: Connect the previous story problem directly to why today’s sponsor helps.',
      },
      {
        type: 'callout',
        calloutIcon: '📌',
        content: 'Key Talking Points: Core benefit · Personal example · Promo code / link in description.',
        badges: ['screen'],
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
    keywords: 'cta call to action subscribe outro comment next video',
    blocks: [
      {
        type: 'callout',
        calloutIcon: '🎬',
        content: 'Question CTA: Let me know in the comments which clue caught you off guard first.',
        badges: ['screen'],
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
    ...(draft.label ? { label: draft.label } : {}),
    ...(draft.calloutIcon ? { calloutIcon: draft.calloutIcon } : {}),
    ...(draft.badges && draft.badges.length > 0 ? { badges: [...draft.badges] } : {}),
  }));
}
