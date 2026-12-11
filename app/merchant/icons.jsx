"use client";
// Ikon garis portal merchant — gaya pratinjau T Merchant (Andrea
// 11 Des 2026): outline SVG, stroke membulat, currentColor, tanpa
// emoji. Dipakai menu bawah, pintas dashboard, baris Lainnya, dan
// kartu keunggulan landing.
const PATHS = {
  home: <path d="M4 11.5 12 4l8 7.5M6 10v9h12v-9M10 19v-5h4v5" />,
  receipt: <path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21zM9 8h6M9 12h6" />,
  book: <path d="M5 4a2 2 0 0 1 2-2h13v18H7a2 2 0 0 0-2 2zM5 18a2 2 0 0 1 2-2h13" />,
  wallet: <path d="M3 7a2 2 0 0 1 2-2h13v3M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16.5 14h.01" />,
  grid: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  tag: <path d="M3.5 12.5v-9h9L21 12l-8.5 8.5zM7.5 7.5h.01" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />,
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />,
  store: <path d="M4 10v10h16V10M3 6.5 5 3h14l2 3.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM9.5 20v-6h5v6" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 14.9c1.6.8 2.5 2.4 2.5 5.1" /></>,
  user: <><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20.5c1-3.6 4-5.5 7.5-5.5s6.5 1.9 7.5 5.5" /></>,
  logout: <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M16 8l4 4-4 4M20 12H10" />,
  back: <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />,
  chevron: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  bell: <path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0" />,
  percent: <path d="M19 5 5 19M7 7.5h.01M17 16.5h.01" />,
  bank: <path d="m3 9.5 9-6 9 6M5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 20.5h18" />,
  idcard: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><circle cx="8" cy="11" r="2.2" /><path d="M5 16.5c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14.5 9.5H18M14.5 13H18" /></>,
  shield: <path d="M12 3 5 5.5v5c0 4.8 3 8.4 7 10 4-1.6 7-5.2 7-10v-5zM9 11.5l2.2 2.2L15.5 9.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  camera: <path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />,
  pin: <><path d="M12 21s-6.5-5.4-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z" /><circle cx="12" cy="10.5" r="2.3" /></>,
  cash: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.8" /><path d="M6 9.5h.01M18 14.5h.01" /></>,
  utensils: <path d="M7 3v7M4.5 3v4a2.5 2.5 0 0 0 5 0V3M7 10v11M17.5 3c-1.8 1.5-2.5 4-2.5 6.5 0 2 .8 3 2.5 3V21M17.5 3v9.5" />,
};

export function MrcIcon({ name, size = 24, className }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name] || PATHS.grid}
    </svg>
  );
}
