import React from 'react';
import { useIsDarkTheme } from '../utils/theme';

interface ProgressRingProps {
  value: number;
  max: number;
  size?: number;
  strokeWidth?: number;
  darkMode?: boolean;
  color?: string;
  textColor?: string;
  showValue?: boolean;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  value,
  max,
  size = 15,
  strokeWidth: explicitStroke,
  darkMode: explicitDarkMode,
  color,
  textColor,
  showValue = false,
}) => {
  const docDark = useIsDarkTheme();
  const darkMode = explicitDarkMode ?? docDark;
  const safeMax = max > 0 ? max : 10;
  const ratio = Math.min(Math.max(0, value / safeMax), 1);
  const strokeWidth = explicitStroke ?? (size >= 28 ? 3 : size >= 18 ? 2.4 : 2.1);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);
  const arcColor = color || (darkMode ? '#D45060' : '#800020');
  const label = String(value);
  const valueFontSize =
    label.length >= 4
      ? Math.max(8.5, Math.round(size * 0.27))
      : Math.max(10, Math.round(size * 0.34));

  return (
    <span
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        className="shrink-0 -rotate-90 block"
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
            stroke={arcColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        )}
      </svg>
      {showValue && (
        <span
          className="absolute inset-0 flex items-center justify-center font-bold tabular-nums leading-none tracking-tight select-none pointer-events-none"
          style={{
            fontSize: `${valueFontSize}px`,
            color: textColor || (darkMode ? '#F5EFE6' : '#1D1D1F'),
          }}
        >
          {label}
        </span>
      )}
    </span>
  );
};

interface YellowStarIconProps {
  size?: number;
  filled?: boolean;
  color?: string;
}

const STAR_PATH =
  'M12 2.5l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.04l-5.7 3 1.09-6.35L2.78 9.2l6.37-.93L12 2.5z';

export const YellowStarIcon: React.FC<YellowStarIconProps> = ({
  size = 15,
  filled = true,
  color,
}) => {
  const customColor = color?.trim();
  const fillColor = filled
    ? customColor || '#FACC15'
    : customColor
      ? `${customColor}2E`
      : 'rgba(250, 204, 21, 0.22)';
  const strokeColor = customColor || '#CA8A04';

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
        fill={fillColor}
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
};
