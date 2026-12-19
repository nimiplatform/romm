export interface RomMLogoProps {
  readonly compact?: boolean;
  readonly size?: number;
}

/**
 * Official RomM isotipo mark (preserved from upstream AGPL-3.0 artwork).
 */
export function RomMLogo({ compact = false, size = 36 }: RomMLogoProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        viewBox="0 0 270.933 270.933"
        width={size}
        height={size}
        className="shrink-0 drop-shadow-sm"
        aria-hidden="true"
      >
        <defs>
          <clipPath id="romm-mark-clip">
            <circle cx="135.466" cy="135.466" r="133" />
          </clipPath>
        </defs>
        <g clipPath="url(#romm-mark-clip)">
          <rect width="271" height="271" fill="#ede5f8" />
          <path d="M242.6 0 0 242.6V271h271V0Z" fill="#bea4e1" />
          <path
            d="M183.1 271c-1.4 0-22.9-25.2-44.3-41.9-5.9-4.6-12.5-8.9-19.6-11.1-4.5-1.4-18.3-1.4-51-1.4H0V55.2l47 .1c20.7.1 21.6-.1 25-1.6 7.1-3.2 36.5-40.5 44-43.9 3.8-1.7 8.8-2.5 12.7-1.7 13.7 2.2 26.5 4.8 49.8 14.6 6.3 2.9 13.4 6.6 15.6 8.6 5.9 6.6 11.4 20.4 17.8 39.2 7.5 22.1 15.6 46.8 20.6 69.2 3.1 13.8 6.4 38.6-7.3 61.5H183.1Z"
            fill="#371f69"
          />
          <path
            d="M115.9 9.3c-7 3.2-37.4 41.2-44 44.1-3.3 1.5-4.3 1.6-24.9 1.6H0v161.5h26.5L204.3 38.4c-1.7-2.8-4.7-6.4-9.8-9.2-10.1-5.1-27.7-12.2-59.5-19.5-5.7-1.3-12.9-3.2-19.1-.4Z"
            fill="#553e98"
          />
          <circle cx="145.3" cy="66.2" r="16.7" fill="#e6c7a7" />
          <circle cx="114.1" cy="97.2" r="16.7" fill="#e6c7a7" />
          <circle cx="177.1" cy="96.6" r="16.7" fill="#e1a38d" />
          <circle cx="145.3" cy="128.7" r="16.7" fill="#e1a38d" />
        </g>
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="flex items-baseline gap-1.5">
            <span
              className="text-lg font-extrabold tracking-tight"
              style={{ color: 'var(--rm-text)' }}
            >
              RomM
            </span>
            <span
              className="text-[10px] font-semibold uppercase tracking-[0.16em]"
              style={{ color: 'var(--rm-accent)' }}
            >
              Companion
            </span>
          </div>
          <p className="mt-0.5 text-[11px] m-0" style={{ color: 'var(--rm-text-subtle)' }}>
            Retro Game Library
          </p>
        </div>
      )}
    </div>
  );
}
