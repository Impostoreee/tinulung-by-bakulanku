// Riwayat driver tidak mentok 20 (paket bug sedang T Driver poin 7,
// 12 Des 2026) — helper murni pagination "Muat lagi" untuk UI
// Pendapatan/Akun, bisa diuji node tanpa DB/browser.
//
// Server jujur soal sisa data:
//   - GET /drivers/me/earnings: recent_orders / entries /
//     bonus_entries masing-masing membawa meta offset
//     { offset, limit, total, returned, has_more, next_offset }
//     (offsetPageMeta) dan menerima <bagian>_offset/<bagian>_limit.
//   - GET /rides/history + GET /drivers/me/payouts: meta halaman
//     { page, limit, total, total_pages } (pageMeta).
// Tombol Muat lagi HANYA tampil bila meta bilang masih ada; daftar
// digabung tanpa duplikat (halaman offset bisa tumpang tindih bila
// baris baru masuk di antara dua muatan).

// Gabung daftar lama + halaman berikutnya, buang duplikat menurut
// kunci (id / order_id). Urutan lama dipertahankan, baris baru
// ditambahkan di belakang sesuai urutan server.
export function mergeHistoryByKey(existing, incoming, key = "id") {
  const seen = new Set();
  const out = [];
  for (const item of [...(existing || []), ...(incoming || [])]) {
    const k = item?.[key];
    if (k != null) {
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(item);
  }
  return out;
}

// Masih ada halaman sesudah meta offset server? next_offset null =
// habis. Meta hilang/rusak -> false (jangan tampilkan tombol yang
// tidak bisa membuktikan masih ada data).
export function offsetHistoryHasMore(meta) {
  return Boolean(meta && meta.has_more && meta.next_offset != null);
}

export function offsetHistoryNextOffset(meta) {
  return offsetHistoryHasMore(meta) ? meta.next_offset : null;
}

// Masih ada halaman sesudah meta halaman (page/total_pages)?
export function pageHistoryHasMore(meta) {
  if (!meta) return false;
  const page = Number(meta.page);
  const totalPages = Number(meta.total_pages);
  return Number.isFinite(page) && Number.isFinite(totalPages) && page < totalPages;
}

// Label mutasi saldo dari ref_type/entry_type ledger — deskripsi
// ledger mentah TIDAK ditampilkan (memuat UUID order internal).
// Jenis tak dikenal jatuh ke label umum, bukan enum mentah.
const LEDGER_LABEL_KEYS = {
  PAYMENT: "drv.earn.entry.payment",
  TIP: "drv.earn.entry.tip",
  TOPUP: "drv.earn.entry.topup",
  PAYOUT: "drv.earn.entry.payout",
  CASH_COMMISSION: "drv.earn.entry.cashCommission",
  REFUND: "drv.earn.entry.refund",
  DEDUCTION: "drv.earn.entry.deduction",
  PROMO: "drv.earn.entry.promo",
};

export function ledgerEntryLabelKey(entry) {
  const code = String(entry?.ref_type || entry?.entry_type || "").toUpperCase();
  return LEDGER_LABEL_KEYS[code] || "drv.earn.entry.other";
}
