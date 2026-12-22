import React from 'react';

interface ProgressRingProps {
  value: number;
  max: number;
  size?: number;
  darkMode?: boolean;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  value,
  max,
  size = 15,
  darkMode = false,
}) => {
  const safeMax = max > 0 ? max : 10;
  const ratio = Math.min(Math.max(0, value / safeMax), 1);
  const strokeWidth = size >= 18 ? 2.4 : 2.1;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="shrink-0 -rotate-90"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={darkMode ? 'rgba(255,255,255,0.16)' : '#E4DDD1'}
        strokeWidth={strokeWidth}
      />
      {ratio > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={darkMode ? '#D45060' : '#800020'}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      )}
    </svg>
  );
};

interface YellowStarIconProps {
  size?: number;
  filled?: boolean;
}

const STAR_PATH =
  'M12 2.5l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.04l-5.7 3 1.09-6.35L2.78 9.2l6.37-.93L12 2.5z';

export const YellowStarIcon: React.FC<YellowStarIconProps> = ({
  size = 15,
  filled = true,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d={STAR_PATH}
        fill={filled ? '#FACC15' : 'rgba(250, 204, 21, 0.22)'}
        stroke="#CA8A04"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
};
