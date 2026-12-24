export const SCRIPTY_REPO_URL = 'https://github.com/shaikhnafiz/scripty';
export const DEVELOPER_FACEBOOK_URL = 'https://www.facebook.com/shaikhmohammad.nafiz/';
export const FEEDBACK_WHATSAPP_BASE_URL = 'https://wa.me/8801953843786';

export const FEEDBACK_CATEGORIES = [
  'Bug Report',
  'Feature Request',
  'Appreciation',
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'github.com',
  'www.facebook.com',
  'facebook.com',
  'wa.me',
]);

export interface FeedbackPayloadInput {
  category: FeedbackCategory;
  rating: number;
  message: string;
  includeAppInfo: boolean;
  appVersion: string;
  platform: string;
  themeLabel: string;
}

/** Validates an external HTTPS URL against Scripty's allowed hosts. */
export function sanitizeAllowedExternalUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Sanitizes free-form feedback text and caps length cleanly so URLs stay safe. */
export function sanitizeFeedbackMessage(raw: string, maxLength = 1000): string {
  const withoutControls = Array.from(raw)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      if (code === 9 || code === 10 || code === 13) return true;
      return code >= 32 && code !== 127;
    })
    .join('');

  return withoutControls
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength);
}

export function detectSafePlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'Desktop';
  const source = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
  if (source.includes('win')) return 'Windows';
  if (source.includes('mac')) return 'macOS';
  if (source.includes('linux')) return 'Linux';
  return 'Desktop';
}

function formatStarLine(rating: number): string | null {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  return `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)} (${rating}/5)`;
}

export function buildFeedbackCopyText(input: FeedbackPayloadInput, maxMessageLen = 1000): string {
  const lines: string[] = [`Scripty Feedback — ${input.category}`];
  const stars = formatStarLine(input.rating);
  if (stars) {
    lines.push(`Rating: ${stars}`);
  }
  const cleanMessage = sanitizeFeedbackMessage(input.message, maxMessageLen);
  if (cleanMessage) {
    lines.push('', cleanMessage);
  }
  if (input.includeAppInfo) {
    lines.push(
      '',
      `App Info: Scripty v${input.appVersion} · ${input.platform} · ${input.themeLabel}`
    );
  }
  return lines.join('\n');
}

export function buildGitHubIssueUrl(input: FeedbackPayloadInput): string {
  if (input.category === 'Appreciation') {
    return SCRIPTY_REPO_URL;
  }
  const cleanMessage = sanitizeFeedbackMessage(input.message, 1000);
  const firstLine = cleanMessage.split('\n')[0]?.trim() || '';
  const summary =
    firstLine.length > 68 ? `${firstLine.slice(0, 65).trimEnd()}...` : firstLine || 'Feedback';
  const title = `[${input.category}] ${summary}`;

  const bodyParts: string[] = [`**Category:** ${input.category}`];
  const stars = formatStarLine(input.rating);
  if (stars) {
    bodyParts.push(`**Rating:** ${stars}`);
  }
  bodyParts.push('', cleanMessage || '_Describe your feedback here..._');
  if (input.includeAppInfo) {
    bodyParts.push(
      '',
      '---',
      `**App Info:** Scripty v${input.appVersion} | ${input.platform} | ${input.themeLabel}`
    );
  }

  const params = new URLSearchParams({
    title,
    body: bodyParts.join('\n'),
  });
  return `${SCRIPTY_REPO_URL}/issues/new?${params.toString()}`;
}

export function buildWhatsAppFeedbackUrl(input: FeedbackPayloadInput): string {
  const concise = buildFeedbackCopyText(input, 700);
  const params = new URLSearchParams({ text: concise });
  return `${FEEDBACK_WHATSAPP_BASE_URL}?${params.toString()}`;
}
