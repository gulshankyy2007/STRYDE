import React from 'react';

interface StrydeLogoProps {
  compact?: boolean;
  className?: string;
}

export const StrydeLogo: React.FC<StrydeLogoProps> = ({ compact = false, className = '' }) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={compact ? 28 : 32}
        height={compact ? 28 : 32}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="64" height="64" rx="14" fill="#15171B" stroke="#262A32" strokeWidth="2.5" />
        <path d="M16 42L26 22H34L24 42H16Z" fill="#F4F5F7" />
        <path d="M29 42L39 22H48L38 42H29Z" fill="#C4F82A" />
      </svg>
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-lg font-bold tracking-[0.14em] text-[#F4F5F7]">
            STRYDE
          </span>
          <span className="text-[10px] font-medium tracking-[0.18em] text-[#9CA3AF] uppercase mt-0.5">
            Train · Track · Transcend
          </span>
        </div>
      )}
    </div>
  );
};
