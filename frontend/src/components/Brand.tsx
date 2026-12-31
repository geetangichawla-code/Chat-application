interface BrandProps {
  compact?: boolean;
  className?: string;
}

/** Speech-bubble mark + wordmark. Purely decorative markup; no external assets. */
export function Brand({ compact = false, className = '' }: BrandProps) {
  return (
    <span className={`brand ${compact ? 'brand-compact' : ''} ${className}`.trim()}>
      <span className="brand-glyph" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="21" height="21" fill="none">
          <path
            d="M6.5 10.2a4.7 4.7 0 0 1 4.7-4.7h9.6a4.7 4.7 0 0 1 4.7 4.7v6.1a4.7 4.7 0 0 1-4.7 4.7h-4.9L10 25.4v-4.4h-.2a3.3 3.3 0 0 1-3.3-3.3v-7.5Z"
            fill="#fbf4e7"
          />
          <circle cx="12.2" cy="13.7" r="1.45" fill="#1c5f4a" />
          <circle cx="16" cy="13.7" r="1.45" fill="#1c5f4a" />
          <circle cx="19.8" cy="13.7" r="1.45" fill="#1c5f4a" />
        </svg>
      </span>
      {!compact && (
        <span className="brand-name">
          Chat<span>App</span>
        </span>
      )}
    </span>
  );
}
