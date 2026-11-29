import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// Home-screen icon: the brand mark in white on the ink tile (same as icon.svg).
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b0a10" }}>
        <svg width="132" height="132" viewBox="0 2.5 32 32" fill="#ffffff">
          <path d="M4 24a12 12 0 0 1 24 0h-4a8 8 0 0 0-16 0Z" />
          <path d="M2 24a14 14 0 0 1 3.2-8.9l2.9 2.8A10 10 0 0 0 6 24Z" fillOpacity=".55" />
          <path d="M30 24a14 14 0 0 0-3.2-8.9l-2.9 2.8A10 10 0 0 1 26 24Z" fillOpacity=".55" />
          <path d="M8.4 12.2A14 14 0 0 1 14 10.1v4a10 10 0 0 0-2.8 1Z" fillOpacity=".75" />
          <path d="M23.6 12.2A14 14 0 0 0 18 10.1v4a10 10 0 0 1 2.8 1Z" fillOpacity=".75" />
          <circle cx="16" cy="24" r="3" />
        </svg>
      </div>
    ),
    size,
  );
}
