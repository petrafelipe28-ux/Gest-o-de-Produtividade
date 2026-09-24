import React from 'react';

interface SkeletonProps {
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = '' }) => {
  return (
    <div
      className={`skeleton-shimmer rounded-[6px] ${className}`}
      aria-hidden="true"
    />
  );
};

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({
  rows = 5,
  cols = 6
}) => {
  return (
    <div className="space-y-3 p-4 animate-in fade-in duration-300">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="flex items-center gap-4 py-2 border-b border-[rgba(230,215,195,0.06)]">
          {Array.from({ length: cols }).map((_, cIdx) => (
            <Skeleton
              key={cIdx}
              className={`h-5 ${
                cIdx === 0 ? 'w-10' : cIdx === 1 ? 'w-48' : 'flex-1'
              }`}
            />
          ))}
        </div>
      ))}
    </div>
  );
};
