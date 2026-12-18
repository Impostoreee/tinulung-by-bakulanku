// Ilustrasi hero — SVG datar grayscale (rebuild monokrom
// 18 Des 2026; komponen ini saat ini tidak dipakai halaman mana
// pun). Gambar buatan sendiri (langit,
// gedung, pohon, jalan, dan pengendara motor). Bukan aset Gojek atau
// gambar berlisensi lain. Murni dekoratif (aria-hidden), jadi tidak
// menambah beban gambar eksternal dan tidak merusak bila SVG gagal.
export default function HeroScene() {
  return (
    <svg
      className="hero-scene"
      viewBox="0 0 800 460"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="hs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d4d4d4" />
          <stop offset="60%" stopColor="#e5e5e5" />
          <stop offset="100%" stopColor="#f5f5f5" />
        </linearGradient>
        <linearGradient id="hs-road" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a3a3a3" />
          <stop offset="100%" stopColor="#737373" />
        </linearGradient>
      </defs>
      <rect width="800" height="460" fill="url(#hs-sky)" />
      <circle cx="668" cy="72" r="34" fill="#e5e5e5" />
      <g fill="#ffffff" opacity="0.9">
        <ellipse cx="150" cy="70" rx="52" ry="18" />
        <ellipse cx="190" cy="58" rx="38" ry="15" />
        <ellipse cx="470" cy="110" rx="60" ry="16" />
        <ellipse cx="520" cy="96" rx="40" ry="13" />
      </g>
      {/* Gedung-gedung kota di kejauhan */}
      <g fill="#c4c4c4">
        <rect x="30" y="220" width="70" height="140" rx="6" />
        <rect x="115" y="190" width="60" height="170" rx="6" />
        <rect x="620" y="200" width="66" height="160" rx="6" />
        <rect x="700" y="230" width="70" height="130" rx="6" />
      </g>
      <g fill="#ffffff" opacity="0.55">
        <rect x="48" y="240" width="14" height="12" />
        <rect x="72" y="240" width="14" height="12" />
        <rect x="48" y="268" width="14" height="12" />
        <rect x="72" y="268" width="14" height="12" />
        <rect x="130" y="210" width="12" height="12" />
        <rect x="150" y="210" width="12" height="12" />
        <rect x="130" y="238" width="12" height="12" />
        <rect x="636" y="220" width="14" height="12" />
        <rect x="658" y="220" width="14" height="12" />
        <rect x="636" y="248" width="14" height="12" />
      </g>
      {/* Pohon dan palem */}
      <g>
        <rect x="238" y="300" width="10" height="60" fill="#525252" />
        <circle cx="243" cy="280" r="42" fill="#404040" />
        <circle cx="210" cy="298" r="28" fill="#525252" />
        <circle cx="276" cy="298" r="28" fill="#333333" />
        <path d="M560 360 Q566 300 560 260" stroke="#525252" strokeWidth="8" fill="none" strokeLinecap="round" />
        <g stroke="#333333" strokeWidth="7" fill="none" strokeLinecap="round">
          <path d="M560 262 Q520 240 496 258" />
          <path d="M560 262 Q600 238 626 256" />
          <path d="M560 262 Q540 224 516 214" />
          <path d="M560 262 Q584 222 610 212" />
          <path d="M560 262 Q560 220 560 200" />
        </g>
      </g>
      {/* Jalan */}
      <rect x="0" y="360" width="800" height="100" fill="url(#hs-road)" />
      <g stroke="#ffffff" strokeWidth="6" strokeDasharray="26 22" opacity="0.85">
        <line x1="0" y1="412" x2="800" y2="412" />
      </g>
      {/* Pengendara motor (siluet hitam) */}
      <g fill="#111111">
        <circle cx="330" cy="386" r="20" />
        <circle cx="330" cy="386" r="9" fill="#e5e5e5" />
        <circle cx="470" cy="386" r="20" />
        <circle cx="470" cy="386" r="9" fill="#e5e5e5" />
        <path d="M330 386 L392 330 L452 336 L470 386 L440 386 L420 352 L398 352 L360 386 Z" />
        <path d="M392 330 L410 296 L436 296 L452 336 Z" />
        <circle cx="420" cy="272" r="17" />
        <path d="M404 288 L388 330 L420 330 L436 296 L428 282 Z" />
      </g>
      <path d="M404 288 L372 316 L396 330" stroke="#111111" strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M428 282 L452 300 L446 336" stroke="#111111" strokeWidth="9" fill="none" strokeLinecap="round" />
    </svg>
  );
}
