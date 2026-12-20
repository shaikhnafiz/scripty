import React, { useState } from 'react';
import { Layers } from 'lucide-react';
import scriptyLogo from '../assets/Scripty_logo.svg';

interface ScriptyLogoProps {
  className?: string;
}

export const ScriptyLogo: React.FC<ScriptyLogoProps> = ({ className = 'w-8 h-8' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <Layers className={`${className} text-[#007AFF] shrink-0`} />;
  }

  return (
    <img
      src={scriptyLogo}
      alt="Scripty"
      onError={() => setFailed(true)}
      className={`object-contain shrink-0 select-none ${className}`}
    />
  );
};
