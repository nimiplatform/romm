import { Star } from 'lucide-react';

export interface StarRatingProps {
  readonly value: number | null;
  readonly onChange?: (next: number | null) => void;
  readonly size?: 'sm' | 'md';
}

export function StarRating({ value, onChange, size = 'md' }: StarRatingProps) {
  const starSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const score = value ?? 0;

  if (!onChange) {
    return (
      <span
        className="inline-flex items-center gap-0.5 text-[var(--romm-gold)]"
        aria-label={value !== null ? `${value.toFixed(1)} out of 5 stars` : 'Unrated'}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={starSize}
            fill={score >= n ? 'currentColor' : score >= n - 0.5 ? 'currentColor' : 'none'}
            fillOpacity={score >= n ? 1 : score >= n - 0.5 ? 0.45 : 0}
          />
        ))}
        {value !== null && (
          <span className="ml-1 text-xs font-bold tabular-nums text-[var(--romm-fg)]">
            {value.toFixed(1)}
          </span>
        )}
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = score >= star;
        const half = !filled && score >= star - 0.5;
        return (
          <button
            key={star}
            type="button"
            onClick={() => {
              if (value === star) onChange(star - 0.5);
              else if (value === star - 0.5) onChange(null);
              else onChange(star);
            }}
            aria-label={`Rate ${star} stars`}
            title={`Click to set ${star}★ (click again for ${star - 0.5}★)`}
            className="rounded-md p-1 text-[var(--romm-gold)] transition-transform hover:scale-110 hover:bg-[var(--romm-surface-hover)]"
          >
            <Star
              className={starSize}
              fill={filled || half ? 'currentColor' : 'none'}
              fillOpacity={filled ? 1 : half ? 0.45 : 0}
            />
          </button>
        );
      })}
      <span className="ml-1 text-xs font-semibold tabular-nums text-[var(--romm-fg-muted)]">
        {value !== null ? `${value.toFixed(1)} / 5.0` : 'Unrated'}
      </span>
      {value !== null && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="ml-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--romm-fg-muted)] hover:bg-[var(--romm-surface-hover)] hover:text-[var(--romm-fg)]"
        >
          Clear
        </button>
      )}
    </div>
  );
}
