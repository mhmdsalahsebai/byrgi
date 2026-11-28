import type React from "react";

// Painted lavender landscape, the same artwork as the public site hero.
// Pure SVG so it scales without an image download.
export function Scenery({ id = "ls", className = "" }: { id?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 1200 640"
      preserveAspectRatio="xMidYMid slice"
      className={`absolute inset-0 size-full ${className}`}
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7d74cf" />
          <stop offset=".45" stopColor="#a9a1e6" />
          <stop offset=".8" stopColor="#d8d2f6" />
        </linearGradient>
        <linearGradient id={`${id}-far`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a497e6" />
          <stop offset="1" stopColor="#8a76d9" />
        </linearGradient>
        <linearGradient id={`${id}-mid`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a62d8" />
          <stop offset=".6" stopColor="#a457cf" />
          <stop offset="1" stopColor="#7c4fd0" />
        </linearGradient>
        <linearGradient id={`${id}-front`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b44fcb" />
          <stop offset=".5" stopColor="#7a39c0" />
          <stop offset="1" stopColor="#4a2496" />
        </linearGradient>
        <filter id={`${id}-cloud`} x="-30%" y="-80%" width="160%" height="260%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
        <filter id={`${id}-haze`}>
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <filter id={`${id}-grass`} x="-5%" y="-10%" width="110%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.02 0.7" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="18" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="1" seed="9" result="g" />
          <feColorMatrix
            in="g"
            type="matrix"
            values="0 0 0 0 0.98  0 0 0 0 0.66  0 0 0 0 0.96  0 0 0 3.2 -2.05"
            result="dots"
          />
          <feComposite in="dots" in2="d" operator="in" result="flowers" />
          <feMerge>
            <feMergeNode in="d" />
            <feMergeNode in="flowers" />
          </feMerge>
        </filter>
      </defs>

      <rect width="1200" height="640" fill={`url(#${id}-sky)`} />
      <g filter={`url(#${id}-cloud)`} fill="#fff">
        <ellipse cx="220" cy="140" rx="260" ry="46" opacity=".55" />
        <ellipse cx="760" cy="90" rx="320" ry="40" opacity=".45" />
        <ellipse cx="1040" cy="210" rx="220" ry="36" opacity=".5" />
        <ellipse cx="520" cy="250" rx="300" ry="34" opacity=".4" />
      </g>

      <path
        filter={`url(#${id}-haze)`}
        fill={`url(#${id}-far)`}
        opacity=".85"
        d="M0 360 C150 320 290 330 420 350 S700 310 860 330 1100 300 1200 320 V640 H0Z"
      />
      <path
        filter={`url(#${id}-grass)`}
        fill={`url(#${id}-mid)`}
        d="M-20 430 C140 360 300 370 460 410 S760 360 930 380 1130 350 1220 370 V640 H-20Z"
      />
      <path
        filter={`url(#${id}-grass)`}
        fill={`url(#${id}-front)`}
        d="M-20 520 C120 450 260 440 420 480 S640 560 820 500 1080 430 1220 470 V660 H-20Z"
      />
      <path
        filter={`url(#${id}-grass)`}
        fill="#5a2aa8"
        opacity=".9"
        d="M-20 600 C200 560 380 590 560 610 S900 560 1220 590 V660 H-20Z"
      />
    </svg>
  );
}

/**
 * Sign-in style page: the form on the left, the landscape panel on the right
 * (hidden on small screens). Used by /login and /consent.
 */
export function AuthFrame({ brand, children, footer }: {
  brand: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div>{brand}</div>
        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-sm">{children}</div>
        </div>
        {footer && <div className="text-center text-xs text-fg-subtle">{footer}</div>}
      </div>
      <div className="hidden p-3 lg:block">
        <div className="relative size-full overflow-hidden rounded-hero shadow-float">
          <Scenery id="auth" />
          <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-ink/30 to-transparent p-10">
            <p className="max-w-sm font-display text-3xl font-normal tracking-tight text-ink-fg dark:text-fg">
              Your AI stack, on your servers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
