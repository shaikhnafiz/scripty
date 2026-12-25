import React, { useState } from 'react';
import { Film, Video } from 'lucide-react';
import { parseVideoEmbedUrl } from '../../utils/richText';

interface VideoBlockViewProps {
  videoUrl?: string;
  videoCaption?: string;
  onChangeUrl: (url: string) => void;
  onChangeCaption: (caption: string) => void;
}

export const VideoBlockView: React.FC<VideoBlockViewProps> = ({
  videoUrl,
  videoCaption,
  onChangeUrl,
  onChangeCaption,
}) => {
  const [draftUrl, setDraftUrl] = useState(videoUrl || '');
  const [editing, setEditing] = useState(!videoUrl);
  const parsed = parseVideoEmbedUrl(videoUrl);

  return (
    <div className="rounded-[14px] border border-[var(--sc-border-strong)] bg-[var(--sc-inset)]/45 p-3.5 space-y-2.5">
      {(!parsed || editing) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = draftUrl.trim();
            if (!trimmed) return;
            onChangeUrl(trimmed);
            setEditing(false);
          }}
          className="flex items-center gap-2"
        >
          <Video className="w-5 h-5 text-[var(--sc-accent)] shrink-0" />
          <input
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="Paste YouTube, Vimeo, or MP4 video URL..."
            className="flex-1 px-3 py-2 sq-sm bg-[var(--sc-surface)] border border-[var(--sc-border-neutral)] text-[14px] text-[var(--sc-text)] outline-none focus:ring-2 focus:ring-[var(--sc-accent-soft)]/30"
          />
          <button
            type="submit"
            className="px-4 py-2 sq-sm bg-[var(--sc-accent-cta)] hover:bg-[var(--sc-accent-cta-hover)] text-white text-[14px] font-semibold transition-colors"
          >
            Embed
          </button>
        </form>
      )}

      {parsed && (
        <div className="relative group/vid w-full aspect-video sq-md overflow-hidden border border-black/[0.08] bg-black">
          {parsed.kind === 'direct' ? (
            <video controls src={parsed.embedUrl} className="w-full h-full object-contain" />
          ) : (
            <iframe
              src={parsed.embedUrl}
              title={videoCaption || 'Reference video'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          )}
          <button
            type="button"
            onClick={() => {
              setDraftUrl(videoUrl || '');
              setEditing(true);
            }}
            className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-3 py-1 sq-xs bg-black/70 text-white text-[14px] font-medium opacity-0 group-hover/vid:opacity-100 transition-opacity"
          >
            <Film className="w-4 h-4" />
            <span>Change URL</span>
          </button>
        </div>
      )}

      <input
        value={videoCaption || ''}
        onChange={(e) => onChangeCaption(e.target.value)}
        placeholder="Reference video caption..."
        className="w-full text-center text-[14px] text-[var(--sc-muted)] bg-transparent outline-none"
      />
    </div>
  );
};
