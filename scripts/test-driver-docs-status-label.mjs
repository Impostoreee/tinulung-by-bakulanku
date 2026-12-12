// Uji label status Dokumen (temuan 12 Des 2026 19:49 WIB): halaman
// Dokumen menulis "Menunggu verifikasi" padahal driver TL-0001 +
// kelima dokumen wajib sudah APPROVED di server. Snapshot
// localStorage basi PENDING tampil seketika sebelum server menimpa.
// Jalankan: node scripts/test-driver-docs-status-label.mjs
import { readFileSync } from "node:fs";

const status = await import("../app/lib/tinulung-driver-status.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// Snapshot basi PENDING + semua dokumen wajib APPROVED -> Disetujui.
cek("PENDING basi + semua approved", status.effectiveDriverStatus({ driverStatus: "PENDING", allRequiredApproved: true }), "APPROVED");
cek("kosong + semua approved", status.effectiveDriverStatus({ driverStatus: "", allRequiredApproved: true }), "APPROVED");
cek("label tampil Disetujui", driverDict.id[status.driverStatusLabelKey(status.effectiveDriverStatus({ driverStatus: "PENDING", allRequiredApproved: true }))], "Disetujui");
// Belum semua approved: PENDING tetap jujur menunggu.
cek("PENDING belum lengkap", status.effectiveDriverStatus({ driverStatus: "PENDING", allRequiredApproved: false }), "PENDING");
// Admin menangguhkan/menolak driver berdokumen lengkap: tidak ditimpa.
cek("SUSPENDED tidak ditimpa", status.effectiveDriverStatus({ driverStatus: "SUSPENDED", allRequiredApproved: true }), "SUSPENDED");
cek("REJECTED tidak ditimpa", status.effectiveDriverStatus({ driverStatus: "REJECTED", allRequiredApproved: true }), "REJECTED");
cek("APPROVED tetap", status.effectiveDriverStatus({ driverStatus: "APPROVED", allRequiredApproved: false }), "APPROVED");

// Halaman Dokumen memakai status efektif + snapshot status maks 15
// menit (daftar tetap seketika, baris status menunggu server).
const page = readFileSync(new URL("../app/driver/dokumen/page.jsx", import.meta.url), "utf8");
cek("dokumen pakai effectiveDriverStatus", page.includes("effectiveDriverStatus({ driverStatus, allRequiredApproved: allApproved })"), true);
cek("label dari shownStatus", page.includes("driverStatusLabelKey(shownStatus)"), true);
cek("snapshot status maks 15 menit", page.includes("900000"), true);
cek("konfirmasi unggah ulang status efektif", page.includes("allRequiredApproved: REQUIRED_TYPES.every"), true);

if (gagal) {
  console.error(`${gagal} uji GAGAL`);
  process.exit(1);
}
console.log("Semua uji label status Dokumen lulus.");
