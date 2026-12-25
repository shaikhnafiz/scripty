import type { ScriptBadge, ScriptBlock, ScriptDocument } from '../../types/scripty';
import { getBlockListItems, resolveCalloutExportPrefix } from '../../utils/listBlocks';
import { htmlToMarkdownText, htmlToPlainText } from '../../utils/richText';

function formatLegacyBlockBadges(block: ScriptBlock, badgeById: Map<string, ScriptBadge>): string {
  if (!block.badges || block.badges.length === 0) return '';
  const tags: string[] = [];
  for (const id of block.badges) {
    const badge = badgeById.get(id);
    if (badge?.label) tags.push(`[${badge.label}]`);
  }
  return tags.join(' ');
}

function serializeBlockInline(
  block: ScriptBlock,
  format: 'txt' | 'md',
  badgeById: Map<string, ScriptBadge>
): string {
  const legacyTags = formatLegacyBlockBadges(block, badgeById);
  const body = block.htmlContent
    ? format === 'md'
      ? htmlToMarkdownText(block.htmlContent)
      : htmlToPlainText(block.htmlContent, { includeBadges: true })
    : block.content;
  const trimmedBody = body.trim();
  if (legacyTags && trimmedBody) return `${legacyTags} ${trimmedBody}`;
  return legacyTags || trimmedBody;
}

export function serializeScriptDocumentText(
  doc: ScriptDocument,
  format: 'txt' | 'md',
  allBadges: ScriptBadge[]
): string {
  const badgeById = new Map<string, ScriptBadge>();
  for (const b of allBadges) badgeById.set(b.id, b);

  const lines: string[] = [];
  const title = doc.metadata.title?.trim() || 'Untitled Script';
  if (format === 'md') {
    lines.push(`# ${title}`, '');
  } else {
    lines.push(title, '='.repeat(Math.min(48, Math.max(8, title.length))), '');
  }

  let numberedIdx = 0;
  for (const block of doc.blocks) {
    if (block.type === 'infotable') continue;
    if (block.type !== 'numbered-list') numberedIdx = 0;

    if (block.type === 'divider') {
      lines.push(format === 'md' ? '---' : '----------------------------------------', '');
      continue;
    }

    const text = serializeBlockInline(block, format, badgeById);
    if (block.type.startsWith('heading')) {
      const level = Number(block.type.replace('heading', '')) || 1;
      if (format === 'md') {
        lines.push(`${'#'.repeat(Math.min(6, Math.max(1, level)))} ${text}`, '');
      } else {
        lines.push(text.toUpperCase(), '');
      }
      continue;
    }

    if (block.type === 'bullet-list') {
      const items = getBlockListItems(block);
      for (const item of items) {
        const itemText = serializeBlockInline(
          { ...block, content: item.content, htmlContent: item.htmlContent },
          format,
          badgeById
        );
        lines.push(`- ${itemText}`);
      }
      continue;
    }

    if (block.type === 'numbered-list') {
      const items = getBlockListItems(block);
      for (const item of items) {
        numberedIdx += 1;
        const itemText = serializeBlockInline(
          { ...block, content: item.content, htmlContent: item.htmlContent },
          format,
          badgeById
        );
        lines.push(`${numberedIdx}. ${itemText}`);
      }
      continue;
    }

    if (block.type === 'todo') {
      const items = getBlockListItems(block);
      for (const item of items) {
        const itemText = serializeBlockInline(
          { ...block, content: item.content, htmlContent: item.htmlContent },
          format,
          badgeById
        );
        lines.push(`${item.checked ? '[x]' : '[ ]'} ${itemText}`);
      }
      continue;
    }

    if (block.type === 'quote') {
      lines.push(format === 'md' ? `> ${text}` : `"${text}"`, '');
      continue;
    }

    if (block.type === 'callout') {
      const cuePrefix = block.calloutIcon
        ? `${resolveCalloutExportPrefix(block.calloutIcon)} `
        : '';
      lines.push(format === 'md' ? `> ${cuePrefix}${text}` : `${cuePrefix}${text}`, '');
      continue;
    }

    if (block.type === 'toggle') {
      const heading = block.label?.trim() || 'Section';
      lines.push(format === 'md' ? `### ${heading}` : `[${heading}]`);
      if (text) lines.push(text);
      lines.push('');
      continue;
    }

    if (block.type === 'code') {
      if (format === 'md') {
        lines.push(`\`\`\`${block.codeLanguage || ''}`, block.content, '```', '');
      } else {
        lines.push(block.content, '');
      }
      continue;
    }

    if (block.type === 'table' && block.tableData) {
      for (const row of block.tableData) {
        lines.push(format === 'md' ? `| ${row.join(' | ')} |` : row.join('\t'));
      }
      lines.push('');
      continue;
    }

    if (block.type === 'image') {
      if (block.imageCaption?.trim()) lines.push(`[Image: ${block.imageCaption.trim()}]`, '');
      continue;
    }

    if (block.type === 'audio') {
      if (block.audioTitle?.trim()) lines.push(`[Audio: ${block.audioTitle.trim()}]`, '');
      continue;
    }

    if (block.type === 'video') {
      const vid = block.videoCaption?.trim() || block.videoUrl?.trim();
      if (vid) lines.push(`[Video: ${vid}]`, '');
      continue;
    }

    if (text) {
      lines.push(text, '');
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

export function triggerTextScriptDownload(
  doc: ScriptDocument,
  format: 'txt' | 'md',
  allBadges: ScriptBadge[]
): string {
  const output = serializeScriptDocumentText(doc, format, allBadges);
  const slug =
    (doc.metadata.title || 'script')
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09ff]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'script';
  const filename = `${slug}.${format}`;
  const blob = new Blob([output], {
    type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
