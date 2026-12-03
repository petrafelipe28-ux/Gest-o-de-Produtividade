import React from 'react';

interface PetraLogoProps {
  className?: string;
  size?: number | string;
  variant?: 'icon' | 'full';
}

/**
 * Logotipo oficial do Grupo Petra com as 3 pedras zen empilhadas e tipografia.
 * Reprodução fiel da identidade corporativa do Grupo Petra.
 */
export const PetraLogo: React.FC<PetraLogoProps> = ({
  className = '',
  size = 36,
  variant = 'icon'
}) => {
  if (variant === 'full') {
    return (
      <svg
        viewBox="0 0 160 180"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        style={{ width: size, height: typeof size === 'number' ? (size * 180) / 160 : size }}
        className={`shrink-0 select-none ${className}`}
        aria-label="Grupo Petra"
      >
        {/* Card background in wine */}
        <rect width="160" height="180" rx="20" fill="#582449" />
        
        {/* Top stone (ivory/white) */}
        <path
          d="M62 34 C62 27, 98 27, 98 34 C98 40, 62 40, 62 34 Z"
          fill="#F7EFE5"
        />
        <ellipse cx="80" cy="34" rx="16" ry="6.5" fill="#FFFFFF" />
        <ellipse cx="80" cy="33.5" rx="14" ry="5.5" fill="#F7EFE5" />

        {/* Middle stone (vibrant terracotta/ochre) */}
        <path
          d="M52 56 C52 46, 108 46, 108 56 C108 66, 52 66, 52 56 Z"
          fill="#E08B2B"
        />
        <ellipse cx="80" cy="56" rx="26" ry="10" fill="#E08B2B" />

        {/* Bottom stone (warm sand/tan) */}
        <path
          d="M42 82 C42 69, 118 69, 118 82 C118 95, 42 95, 42 82 Z"
          fill="#C6B29C"
        />
        <ellipse cx="80" cy="82" rx="36" ry="13" fill="#C6B29C" />

        {/* Text 'grupo' */}
        <text
          x="122"
          y="114"
          textAnchor="end"
          fill="#F7EFE5"
          fontSize="17"
          fontWeight="400"
          letterSpacing="0.5"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          grupo
        </text>

        {/* Text 'Petra' */}
        <text
          x="80"
          y="152"
          textAnchor="middle"
          fill="#F7EFE5"
          fontSize="38"
          fontWeight="500"
          letterSpacing="-0.5"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          Petra
        </text>
      </svg>
    );
  }

  // Variant === 'icon' (Compact badge for headers and small spaces)
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative shrink-0 rounded-[8px] bg-[#582449] border border-[#E6D7C3]/20 flex items-center justify-center shadow-md select-none overflow-hidden ${className}`}
      title="Grupo Petra"
    >
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-[88%] h-[88%]"
      >
        {/* Top stone (ivory/white) */}
        <ellipse cx="50" cy="24" rx="16" ry="7" fill="#FFFFFF" />
        <ellipse cx="50" cy="23.5" rx="14" ry="6" fill="#F7EFE5" />

        {/* Middle stone (vibrant terracotta/ochre) */}
        <ellipse cx="50" cy="45" rx="26" ry="10.5" fill="#E08B2B" />

        {/* Bottom stone (warm sand/tan) */}
        <ellipse cx="50" cy="71" rx="36" ry="13.5" fill="#C6B29C" />

        {/* Tiny subtle text 'Petra' */}
        <text
          x="50"
          y="93"
          textAnchor="middle"
          fill="#F7EFE5"
          fontSize="11"
          fontWeight="700"
          letterSpacing="1"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          PETRA
        </text>
      </svg>
    </div>
  );
};
