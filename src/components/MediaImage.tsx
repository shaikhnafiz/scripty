import React, { useEffect, useState } from 'react';
import { Film, Image as ImageIcon } from 'lucide-react';
import { storageService } from '../services/storage/StorageService';

interface MediaImageProps {
  mediaId?: string;
  alt: string;
  variant: 'thumbnail' | 'poster' | 'cover' | 'inline';
  className?: string;
  fit?: 'contain' | 'cover';
  fadedPlaceholder?: boolean;
}

const GRADIENTS = [
  'from-slate-800 via-indigo-900 to-slate-900',
  'from-zinc-900 via-rose-950 to-slate-900',
  'from-sky-900 via-blue-950 to-slate-900',
  'from-emerald-950 via-teal-900 to-slate-900',
  'from-purple-950 via-fuchsia-950 to-slate-900',
];

function pickGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
}

export const MediaImage: React.FC<MediaImageProps> = ({
  mediaId,
  alt,
  variant,
  className = '',
  fit = 'contain',
  fadedPlaceholder = false,
}) => {
  const [resolved, setResolved] = useState<{
    forId: string;
    url: string | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!mediaId) {
      return () => {
        mounted = false;
      };
    }

    storageService
      .getMediaUrl(mediaId, {
        thumbnail: variant === 'poster' || variant === 'thumbnail',
        display: variant === 'inline' || variant === 'cover',
      })
      .then((url) => {
        if (mounted) {
          setResolved({ forId: mediaId, url, failed: !url });
        }
      })
      .catch(() => {
        if (mounted) {
          setResolved({ forId: mediaId, url: null, failed: true });
        }
      });

    return () => {
      mounted = false;
    };
  }, [mediaId, variant]);

  const activeUrl =
    mediaId && resolved?.forId === mediaId && !resolved.failed ? resolved.url : null;

  if (activeUrl) {
    return (
      <img
        src={activeUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (mediaId) {
            setResolved({ forId: mediaId, url: null, failed: true });
          }
        }}
        className={`${
          fit === 'contain' ? 'object-contain' : 'object-cover object-center'
        } ${className}`}
      />
    );
  }

  const showFaded =
    fadedPlaceholder ||
    !mediaId ||
    (resolved?.forId === mediaId && resolved.failed);

  if (showFaded && (fadedPlaceholder || resolved?.failed)) {
    const label =
      variant === 'poster'
        ? 'No Poster'
        : variant === 'thumbnail'
          ? 'No Thumbnail'
          : 'No Cover';
    return (
      <div
        className={`w-full h-full bg-[var(--sc-inset-soft)] flex flex-col items-center justify-center p-3 text-[var(--sc-muted-soft)] select-none ${className}`}
      >
        {variant === 'poster' ? (
          <Film className="w-7 h-7 opacity-50" />
        ) : (
          <ImageIcon className="w-7 h-7 opacity-50" />
        )}
        <span className="mt-2 text-[13px] font-semibold uppercase tracking-wider opacity-75 text-center">
          {label}
        </span>
      </div>
    );
  }

  const gradient = pickGradient(alt || variant);
  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${gradient} flex flex-col items-center justify-center p-3 text-white/80 select-none ${className}`}
    >
      {variant === 'poster' ? (
        <Film className="w-7 h-7 opacity-75" />
      ) : (
        <ImageIcon className="w-7 h-7 opacity-75" />
      )}
      <span className="mt-1.5 text-[13px] font-medium uppercase tracking-wider opacity-65">
        {variant === 'poster' ? 'Poster' : variant === 'cover' ? 'Cover' : 'Thumbnail'}
      </span>
    </div>
  );
};
