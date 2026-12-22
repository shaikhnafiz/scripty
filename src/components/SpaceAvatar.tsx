import React, { useEffect, useState } from 'react';
import { storageService } from '../services/storage/StorageService';
import type { Space } from '../types/scripty';
import { renderSpaceIcon } from '../utils/spaceIcons';

interface SpaceAvatarProps {
  space: Space;
  sizeClassName?: string;
  iconClassName?: string;
}

export const SpaceAvatar: React.FC<SpaceAvatarProps> = ({
  space,
  sizeClassName = 'w-[43px] h-[43px]',
  iconClassName = 'w-[32px] h-[32px] shrink-0',
}) => {
  const [dpUrl, setDpUrl] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (!space.dpMediaId) {
      return () => {
        mounted = false;
      };
    }
    storageService.getMediaUrl(space.dpMediaId).then((url) => {
      if (mounted) {
        setImgFailed(false);
        setDpUrl(url);
      }
    });
    return () => {
      mounted = false;
    };
  }, [space.dpMediaId]);

  const resolvedImgSrc =
    (space.dpMediaId ? dpUrl : null) || space.imageDataUrl || null;
  const shouldShowImage =
    !imgFailed &&
    Boolean(resolvedImgSrc) &&
    (space.iconType === 'image' || Boolean(space.dpMediaId) || Boolean(space.imageDataUrl));

  if (shouldShowImage && resolvedImgSrc) {
    return (
      <img
        src={resolvedImgSrc}
        alt={space.name}
        onError={() => setImgFailed(true)}
        className={`${sizeClassName} sq-avatar object-cover shrink-0 ring-1 ring-black/10 shadow-2xs`}
      />
    );
  }

  return (
    <span
      className={`${sizeClassName} shrink-0 flex items-center justify-center`}
    >
      {renderSpaceIcon(space.iconName || space.icon, iconClassName, space.color, 1.75)}
    </span>
  );
};
