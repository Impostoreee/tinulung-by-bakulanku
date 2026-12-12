// Status pendaftaran driver di portal driver (paket bug sedang
// T Driver poin 5, 12 Des 2026) — modul murni, bisa diuji node.
//
// Aturan tampil:
//   - Enum server (PENDING/APPROVED/REJECTED/SUSPENDED) TIDAK pernah
//     ditampilkan mentah ke driver; labelnya lewat kamus drv.docs.reg.*
//     (Bahasa Indonesia / Inggris mengikuti bahasa aktif). Enum tak
//     dikenal jatuh ke label "Dalam proses", bukan kode mentahnya.
//   - REJECTED/SUSPENDED: alasan admin (tinulung_drivers.status_reason,
//     migrasi 051; alasan per-dokumen tetap di
//     tinulung_driver_documents.rejection_reason) ditampilkan bila
//     terisi, plus jalan banding/hubungi CS lewat mailto
//     cs@tinulung.web.id pola existing (subjek + ID tampil TL-xxxx +
//     nama driver; UUID internal tidak dipakai).
//   - Unggah ulang dokumen wajib oleh driver APPROVED menurunkan
//     statusnya jadi menunggu verifikasi + offline selama ditinjau
//     (fungsi turunan status migrasi 004/017) — UI wajib minta
//     konfirmasi dulu. Dokumen opsional (SKCK) tidak menurunkan
//     status, jadi tidak perlu peringatan yang tidak jujur.

export const DRIVER_CS_EMAIL = "cs@tinulung.web.id";

// Batas panjang alasan admin yang disimpan (teks bebas dari admin,
// dibaca driver apa adanya — bukan HTML).
export const DRIVER_STATUS_REASON_MAX = 500;

const STATUS_LABEL_KEYS = {
  PENDING: "drv.docs.reg.pending",
  APPROVED: "drv.docs.reg.approved",
  REJECTED: "drv.docs.reg.rejected",
  SUSPENDED: "drv.docs.reg.suspended",
};

export function driverStatusLabelKey(status) {
  return STATUS_LABEL_KEYS[String(status || "").toUpperCase()] || "drv.docs.reg.unknown";
}

// Status yang DITAMPILKAN ke driver (temuan 12 Des 2026 19:49 WIB:
// halaman Dokumen menulis "Menunggu verifikasi" padahal driver +
// kelima dokumen wajib sudah APPROVED di server). Label membaca
// driverStatus apa adanya, termasuk dari snapshot localStorage yang
// tampil seketika sebelum respons server menimpa — snapshot basi
// PENDING terbaca sebagai status sungguhan. Turunan status server
// (migrasi 004) membuat driver APPROVED begitu semua dokumen wajib
// APPROVED, jadi kombinasi PENDING/kosong + semua dokumen wajib
// APPROVED hanya bisa berarti data basi: tampilkan APPROVED.
// REJECTED/SUSPENDED tidak pernah ditimpa (admin bisa menangguhkan
// driver yang dokumennya lengkap).
export function effectiveDriverStatus({ driverStatus, allRequiredApproved } = {}) {
  const s = String(driverStatus || "").toUpperCase();
  if (allRequiredApproved && (s === "PENDING" || s === "")) return "APPROVED";
  return s;
}

// Status yang membuka jalan banding/hubungi CS di portal.
export function isDriverAppealStatus(status) {
  const s = String(status || "").toUpperCase();
  return s === "REJECTED" || s === "SUSPENDED";
}

// Normalisasi alasan dari body admin: string terpotong rapi, kosong
// -> null (alasan lama dibersihkan saat status berubah tanpa alasan
// baru, supaya driver tidak membaca alasan basi). Bukan string ->
// null.
export function normalizeDriverStatusReason(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, DRIVER_STATUS_REASON_MAX);
  return trimmed ? trimmed : null;
}

// Tautan mailto banding ke CS. subject/body sudah dirangkai pemanggil
// dari kamus i18n (berisi label status bahasa aktif, ID TL-xxxx, dan
// nama); di sini hanya di-encode aman. ID/nama kosong tidak dikarang:
// pemanggil mengisi "—" dari datanya sendiri.
export function buildDriverAppealMailto({ subject = "", body = "" } = {}) {
  return `mailto:${DRIVER_CS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Perlukah konfirmasi sebelum unggah? Hanya bila driver sedang
// APPROVED dan dokumennya wajib (bukan opsional): baris dokumen baru
// berstatus PENDING membuat turunan status driver turun ke
// menunggu verifikasi dan is_online dipaksa false sampai admin
// menyetujui lagi. Driver belum APPROVED sudah offline/menunggu,
// unggah ulang tidak mengubah apa pun yang perlu diperingatkan.
export function needsApprovedReuploadConfirm({ driverStatus, optional = false } = {}) {
  return String(driverStatus || "").toUpperCase() === "APPROVED" && !optional;
}
