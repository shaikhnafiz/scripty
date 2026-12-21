import React, { useEffect, useRef, useState } from 'react';
import { Film, Mic, Upload, Video } from 'lucide-react';
import { storageService } from '../../services/storage/StorageService';
import { parseVideoEmbedUrl } from '../../utils/richText';

interface AudioBlockViewProps {
  audioId?: string;
  audioTitle?: string;
  onSelectFile: (file: File) => void;
  onChangeTitle: (title: string) => void;
}

export const AudioBlockView: React.FC<AudioBlockViewProps> = ({
  audioId,
  audioTitle,
  onSelectFile,
  onChangeTitle,
}) => {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void storageService.getMediaUrl(audioId).then((url) => {
      if (active) setAudioUrl(url);
    });
    return () => {
      active = false;
    };
  }, [audioId]);

  return (
    <div className="rounded-[14px] border border-[#800020]/[0.12] bg-[#F3E6D5]/55 px-5 py-3.5 space-y-2.5">
      <input
        ref={inputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onSelectFile(f);
          e.target.value = '';
        }}
      />

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <Mic className="w-5 h-5 text-[#800020] shrink-0" />
          <input
            value={audioTitle || ''}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Voiceover / Audio Note Title..."
            className="flex-1 min-w-0 bg-transparent text-[15px] font-semibold text-[#1D1D1F] placeholder:text-[#8E8A84] outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 sq-xs bg-white border border-black/[0.08] hover:border-[#D45060]/50 text-[14px] font-medium text-[#1D1D1F] shrink-0 transition-colors"
        >
          <Upload className="w-4 h-4 text-[#800020]" />
          <span>{audioUrl ? 'Replace Audio' : 'Upload Audio'}</span>
        </button>
      </div>

      {audioUrl ? (
        <audio controls src={audioUrl} className="w-full h-10" />
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full py-3 sq-sm border border-dashed border-[#800020]/25 bg-white/70 hover:bg-white text-[14px] text-[#6E6E73] transition-colors"
        >
          Click to choose an audio note (.mp3, .wav, .m4a, .ogg)
        </button>
      )}
    </div>
  );
};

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
    <div className="rounded-[14px] border border-[#800020]/[0.12] bg-[#F3E6D5]/45 p-3.5 space-y-2.5">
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
          <Video className="w-5 h-5 text-[#800020] shrink-0" />
          <input
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="Paste YouTube, Vimeo, or MP4 video URL..."
            className="flex-1 px-3 py-2 sq-sm bg-white border border-black/[0.08] text-[14px] text-[#1D1D1F] outline-none focus:ring-2 focus:ring-[#D45060]/30"
          />
          <button
            type="submit"
            className="px-4 py-2 sq-sm bg-[#800020] hover:bg-[#D45060] text-white text-[14px] font-semibold transition-colors"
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
        className="w-full text-center text-[14px] text-[#6E6E73] bg-transparent outline-none"
      />
    </div>
  );
};
