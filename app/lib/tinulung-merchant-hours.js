// Jam operasional + status buka efektif merchant T-Food (Batch B,
// 11 Des 2026). Fungsi MURNI (tanpa DB, tanpa dependensi baru) —
// zona waktu Asia/Jakarta lewat Intl bawaan Node/browser.
//
// Format jam_operasional (jsonb di tinulung_food_merchants):
//   { "1": { "buka": "08:00", "tutup": "21:00" }, ..., "7": null }
// Kunci = hari ISO 1=Senin .. 7=Minggu. null / kunci tidak ada =
// libur hari itu. Jam format "HH:MM" 24 jam (00:00–23:59).
//
// Keputusan tepi (didokumentasikan di sini, dipakai semua route):
//   * tutup < buka  = melewati tengah malam: warung buka dari jam
//     `buka` hari itu sampai jam `tutup` BESOKNYA (mis. Jumat
//     18:00–02:00 berarti Sabtu 01:00 masih buka, Sabtu 03:00 tutup).
//   * buka == tutup = buka 24 JAM pada hari itu (00:00–24:00),
//     TIDAK meluber ke hari berikutnya.
//   * tutup "00:00" dengan buka > "00:00" = tutup tepat tengah
//     malam (kasus tutup < buka dengan ujung 0 menit).
//   * Batas: jam buka inklusif, jam tutup eksklusif (08:00–21:00
//     berarti 21:00 sudah tutup).
//
// Merchant admin lama (owner_user_id NULL, buatan admin sebelum
// portal merchant): syarat foto outlet / jam operasional / menu
// berfoto TIDAK menghalangi tampil (grandfather) — saklar is_open
// tetap berlaku. Merchant berpemilik wajib lengkap ketiganya dulu
// baru tampil ke pelanggan (syaratAktivasi).
//
// Koordinat warung (Jalur A #2, 12 Des 2026): TIDAK ada
// grandfather — pickup T-Food dipaksa ke koordinat merchant
// server-side, jadi warung tanpa koordinat valid tidak bisa
// dipesan sama sekali (driver tidak tahu titik ambil + ongkir
// tidak bisa dinilai). Koordinat wajib di checklist aktivasi
// untuk SEMUA merchant; tanpa koordinat = tidak tampil ke
// pelanggan + order ditolak.

export const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const HARI_ISO = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function menitDari(jam) {
  const [h, m] = String(jam).split(":").map(Number);
  return h * 60 + m;
}

// Validasi + normalisasi jam_operasional dari klien.
//   input null        -> { ok: true, value: null } (kosongkan jadwal)
//   input objek       -> { ok: true, value: {1..7: {buka,tutup}|null} }
//                        (semua kunci 1–7 selalu ada di hasil)
//   selain itu        -> { ok: false }
export function validateJamOperasional(input) {
  if (input == null) return { ok: true, value: null };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false };
  const value = {};
  for (let hari = 1; hari <= 7; hari += 1) value[String(hari)] = null;
  for (const [kunci, isi] of Object.entries(input)) {
    if (!/^[1-7]$/.test(kunci)) return { ok: false };
    if (isi == null) {
      value[kunci] = null;
      continue;
    }
    if (typeof isi !== "object" || Array.isArray(isi)) return { ok: false };
    const buka = String(isi.buka ?? "").trim();
    const tutup = String(isi.tutup ?? "").trim();
    if (!JAM_RE.test(buka) || !JAM_RE.test(tutup)) return { ok: false };
    value[kunci] = { buka, tutup };
  }
  return { ok: true, value };
}

// Baca jam_operasional dari baris DB (objek jsonb / string JSON /
// null) secara toleran. Mengembalikan bentuk ternormalisasi
// {1..7} atau null bila kosong/tidak valid.
export function parseJamOperasional(raw) {
  if (raw == null) return null;
  let obj = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const check = validateJamOperasional(obj);
  return check.ok ? check.value : null;
}

// Ada minimal satu hari buka di jadwal?
export function jamOperasionalTerisi(jamOperasional) {
  const jam = parseJamOperasional(jamOperasional);
  if (!jam) return false;
  return Object.values(jam).some((isi) => isi != null);
}

// Hari ISO (1=Senin..7=Minggu) + menit-dalam-hari di Asia/Jakarta
// untuk instant `now` (Date / string ISO / epoch ms).
export function jakartaHariMenit(now = new Date()) {
  const tanggal = now instanceof Date ? now : new Date(now);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(tanggal);
  const ambil = (type) => parts.find((p) => p.type === type)?.value ?? "";
  const hari = HARI_ISO[ambil("weekday")] ?? 1;
  // hourCycle h23 memberi 00–23; jaga-jaga bila runtime memberi 24.
  const jam = Number(ambil("hour")) % 24;
  const menit = Number(ambil("minute")) || 0;
  return { hari, menit: jam * 60 + menit };
}

// Apakah jadwal mencakup (hari, menit) — termasuk luberan jadwal
// KEMARIN yang melewati tengah malam. Mengembalikan:
//   "BUKA" | "LIBUR" (hari ini libur & tidak ada luberan) |
//   "DI_LUAR_JAM" (hari ini ada jadwal tapi di luar jamnya)
function statusJadwal(jam, hari, menit) {
  const kemarin = hari === 1 ? 7 : hari - 1;
  const jadwalKemarin = jam[String(kemarin)];
  if (jadwalKemarin) {
    const bukaK = menitDari(jadwalKemarin.buka);
    const tutupK = menitDari(jadwalKemarin.tutup);
    // Luberan hanya bila tutup < buka (lewat tengah malam). 24 jam
    // (buka == tutup) berhenti tepat tengah malam, tidak meluber.
    if (tutupK < bukaK && menit < tutupK) return "BUKA";
  }
  const jadwalHariIni = jam[String(hari)];
  if (!jadwalHariIni) return "LIBUR";
  const buka = menitDari(jadwalHariIni.buka);
  const tutup = menitDari(jadwalHariIni.tutup);
  if (buka === tutup) return "BUKA"; // 24 jam hari itu
  if (tutup > buka) {
    return menit >= buka && menit < tutup ? "BUKA" : "DI_LUAR_JAM";
  }
  // tutup < buka: buka dari `buka` sampai tengah malam (lanjutannya
  // besok pagi ditangani luberan di atas).
  return menit >= buka ? "BUKA" : "DI_LUAR_JAM";
}

// Koordinat warung valid? latitude/longitude keduanya angka
// dalam rentang bumi. String numerik dari DB diterima; null /
// kosong / NaN = belum ada titik lokasi.
export function merchantHasValidCoords(merchant) {
  if (!merchant) return false;
  const latRaw = merchant.latitude;
  const lngRaw = merchant.longitude;
  if (latRaw == null || lngRaw == null) return false;
  if (String(latRaw).trim() === "" || String(lngRaw).trim() === "") return false;
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  );
}

// Checklist syarat tampil ke pelanggan.
//   merchant: baris merchant (foto_url, jam_operasional,
//             latitude, longitude, owner_user_id dipakai)
//   menus:    array menu merchant (aktif, foto_url dipakai)
// Merchant admin lama (owner_user_id NULL) = grandfather untuk
// foto/jadwal/menu berfoto supaya warung lama tidak hilang dari
// katalog hanya karena belum punya foto/jadwal/menu berfoto —
// TAPI koordinat tetap wajib untuk semua (pickup dipaksa ke
// titik merchant; tanpa titik order tidak bisa jalan).
export function syaratAktivasi(merchant, menus = []) {
  const koordinat = merchantHasValidCoords(merchant);
  if (!merchant || merchant.owner_user_id == null) {
    return {
      foto_outlet: true,
      jam_operasional: true,
      menu_berfoto: true,
      koordinat,
      lengkap: koordinat,
    };
  }
  const foto_outlet = Boolean(String(merchant.foto_url ?? "").trim());
  const jam_operasional = jamOperasionalTerisi(merchant.jam_operasional);
  const menu_berfoto = (menus || []).some(
    (m) => m && m.aktif === true && Boolean(String(m.foto_url ?? "").trim()),
  );
  return {
    foto_outlet,
    jam_operasional,
    menu_berfoto,
    koordinat,
    lengkap: foto_outlet && jam_operasional && menu_berfoto && koordinat,
  };
}

// Status buka efektif merchant pada instant `now`.
//   merchant: baris merchant (status, aktif, is_open,
//             jam_operasional, tutup_sementara_sampai,
//             owner_user_id dipakai)
//   menus:    opsional — bila diberikan (array), checklist syarat
//             ikut dinilai (BELUM_LENGKAP). Tanpa menus, hanya
//             saklar/jadwal/tutup-sementara yang dinilai.
// Hasil { buka: boolean, alasan } dengan alasan salah satu:
//   BUKA | SAKLAR_TUTUP | TUTUP_SEMENTARA | DI_LUAR_JAM | LIBUR |
//   BELUM_LENGKAP | BELUM_DISETUJUI | SUSPENDED | TIDAK_AKTIF
// Urutan penilaian: status verifikasi -> aktif -> tutup sementara
// -> saklar is_open -> checklist (bila menus diberikan) -> jadwal.
// Merchant admin lama tanpa jadwal: saklar is_open yang menentukan
// (grandfather jam). Merchant berpemilik tanpa jadwal: BELUM_LENGKAP.
export function statusEfektif(merchant, now = new Date(), menus = undefined) {
  if (!merchant) return { buka: false, alasan: "TIDAK_AKTIF" };
  if (merchant.status === "SUSPENDED") {
    return { buka: false, alasan: "SUSPENDED" };
  }
  if (merchant.status != null && merchant.status !== "APPROVED") {
    return { buka: false, alasan: "BELUM_DISETUJUI" };
  }
  if (merchant.aktif !== true) return { buka: false, alasan: "TIDAK_AKTIF" };

  const instant = now instanceof Date ? now : new Date(now);
  if (merchant.tutup_sementara_sampai) {
    const sampai = new Date(merchant.tutup_sementara_sampai);
    if (!Number.isNaN(sampai.getTime()) && sampai.getTime() > instant.getTime()) {
      return { buka: false, alasan: "TUTUP_SEMENTARA" };
    }
  }
  if (merchant.is_open !== true) {
    return { buka: false, alasan: "SAKLAR_TUTUP" };
  }
  // Tanpa koordinat warung tidak pernah buka efektif (Jalur A #2)
  // — dinilai juga tanpa menus, supaya tidak ada jalur tampil/
  // pesan yang melewati checklist.
  if (!merchantHasValidCoords(merchant)) {
    return { buka: false, alasan: "BELUM_LENGKAP" };
  }
  if (Array.isArray(menus) && !syaratAktivasi(merchant, menus).lengkap) {
    return { buka: false, alasan: "BELUM_LENGKAP" };
  }

  const jam = parseJamOperasional(merchant.jam_operasional);
  if (!jam || !Object.values(jam).some((isi) => isi != null)) {
    // Tanpa jadwal: merchant admin lama ikut saklar (grandfather);
    // merchant berpemilik belum lengkap syaratnya.
    return merchant.owner_user_id == null
      ? { buka: true, alasan: "BUKA" }
      : { buka: false, alasan: "BELUM_LENGKAP" };
  }
  const { hari, menit } = jakartaHariMenit(instant);
  const hasil = statusJadwal(jam, hari, menit);
  return { buka: hasil === "BUKA", alasan: hasil };
}

// Tampil ke pelanggan = APPROVED + aktif + checklist lengkap +
// sedang buka efektif. `menus` = semua menu merchant (untuk
// checklist menu berfoto).
export function tampilKePelanggan(merchant, menus = [], now = new Date()) {
  if (!merchant) return false;
  if (merchant.status !== "APPROVED" || merchant.aktif !== true) return false;
  if (!syaratAktivasi(merchant, menus).lengkap) return false;
  return statusEfektif(merchant, now, menus).buka;
}
