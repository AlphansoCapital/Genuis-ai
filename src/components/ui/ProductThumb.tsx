import { useState } from 'react';
import { Package } from 'lucide-react';
import { cn } from '../../lib/utils.ts';

interface ProductThumbProps {
  src?: string | null;
  alt: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function ProductThumb({ src, alt, size = 'md', className }: ProductThumbProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-10 h-10 rounded-md'
      : size === 'lg'
        ? 'w-24 h-24 rounded-lg'
        : 'w-12 h-12 rounded-md';

  if (!src || failed) {
    return (
      <div
        className={cn(
          dims,
          'shrink-0 flex items-center justify-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500',
          className,
        )}
        title={alt}
      >
        <Package className={size === 'lg' ? 'w-7 h-7' : 'w-4 h-4'} />
      </div>
    );
  }

  return (
    <div
      className={cn(
        dims,
        'shrink-0 overflow-hidden bg-white border border-slate-200 dark:border-slate-700 flex items-center justify-center',
        className,
      )}
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain p-0.5"
      />
    </div>
  );
}
