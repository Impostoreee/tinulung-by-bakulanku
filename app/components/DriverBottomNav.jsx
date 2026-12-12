import Link from "next/link";

// Menu bawah driver BERSAMA (Andrea 12 Des 2026 19:31 WIB: "kenapa
// pas buka dokumen icon pesan berubah?"). Dulu dashboard dan halaman
// Dokumen masing-masing menyalin menu ini sendiri, dan keempat ikon
// salinan Dokumen beda gambar dari dashboard (paling kelihatan Pesan:
// dashboard gelembung chat bergaris isi, Dokumen gelembung kosong gaya
// feather; Pendapatan, Beranda, Dokumen juga beda tipis) plus badge
// belum dibaca hanya ada di dashboard. Sekarang satu komponen ini
// dipakai keduanya — ikon (persis versi dashboard/pratinjau), ukuran,
// stroke, warna aktif/tidak aktif, label, dan badge tidak bisa beda
// lagi antar halaman.
//
// Pemakaian:
// - Dashboard: <DriverBottomNav td={td} active={tab} onTab={setTab}
//   unread={totalUnread} /> — Beranda/Pendapatan/Pesan tombol tab
//   dalam halaman, Dokumen tautan rute terpisah.
// - Dokumen: <DriverBottomNav td={td} active="dokumen"
//   unread={unread} className="drv2-docs-nav" /> — semua tautan,
//   className tambahan untuk posisi fixed halaman Dokumen.
const ITEMS = [
  {
    key: "beranda",
    labelKey: "drv.home.tabHome",
    href: "/dashboard",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v9.5h13V10" />
      </svg>
    ),
  },
  {
    key: "pendapatan",
    labelKey: "drv.home.tabEarnings",
    href: "/dashboard?tab=pendapatan",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="6" width="18" height="13" rx="2.5" />
        <path d="M3 10.5h18" />
        <path d="M7 15h4" />
      </svg>
    ),
  },
  {
    key: "pesan",
    labelKey: "drv.home.tabMessages",
    href: "/dashboard?tab=pesan",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a8 8 0 0 1-8 8H4l2.2-2.9A8 8 0 1 1 21 12Z" />
        <path d="M8.5 11h7M8.5 14h4" />
      </svg>
    ),
  },
  {
    key: "dokumen",
    labelKey: "drv.home.tabDocs",
    href: "/dokumen",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 3h9l4 4v14H6z" />
        <path d="M15 3v4h4" />
        <path d="M9 12.5h6M9 16h6" />
      </svg>
    ),
  },
];

export default function DriverBottomNav({ td, active, onTab = null, unread = 0, className = "" }) {
  return (
    <nav className={className ? `drv-nav ${className}` : "drv-nav"}>
      {ITEMS.map((item) => {
        const isActive = active === item.key;
        const inner = (
          <>
            {item.icon}
            <span>{td(item.labelKey)}</span>
            {item.key === "pesan" && unread > 0 && (
              <span className="drv-nav-badge">{unread > 99 ? "99+" : unread}</span>
            )}
          </>
        );
        if (onTab && item.key !== "dokumen") {
          return (
            <button
              key={item.key}
              type="button"
              className={isActive ? "on" : ""}
              aria-current={isActive ? "page" : undefined}
              onClick={() => onTab(item.key)}
            >
              {inner}
            </button>
          );
        }
        return (
          <Link
            key={item.key}
            href={item.href}
            prefetch={item.key === "dokumen" ? true : undefined}
            className={isActive ? "on" : ""}
            aria-current={isActive ? "page" : undefined}
          >
            {inner}
          </Link>
        );
      })}
    </nav>
  );
}
