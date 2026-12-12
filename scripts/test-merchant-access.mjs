// Uji lokal akses merchant Batch F Fase 1 (cabang + peran staf) —
// tanpa DB. Jalankan: node scripts/test-merchant-access.mjs
// Fake client meniru query inti app/lib/tinulung-merchant-access.js
// (penanda /*ma:...*/ di SQL): join outlet+staf aktif, grant dengan
// unik parsial satu-aktif, ubah peran, cabut akses.
// DATABASE_URL sengaja dikosongkan: uji ini tidak boleh menyentuh DB.
delete process.env.DATABASE_URL;

const {
  canMerchant,
  merchantRoleAtLeast,
  merchantUpdateMinRole,
  menuUpdateMinRole,
  listAccessibleMerchants,
  resolveMerchantAccess,
  requireMerchantAccess,
  requireMerchantPermission,
  listMerchantStaff,
  grantMerchantStaffAccess,
  updateMerchantStaffRole,
  revokeMerchantStaffAccess,
  validateStaffInvite,
  staffInviteDecision,
  validateBranchInput,
} = await import("../app/lib/tinulung-merchant-access.js");
const { serializeMerchant } = await import("../app/lib/tinulung-merchant.js");

let total = 0;
let gagal = 0;
function cek(nama, aktual, harap) {
  total += 1;
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(
    `${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`,
  );
  if (!ok) gagal += 1;
}

// ---------- fake DB ----------
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

function fakeDb() {
  const db = { users: [], merchants: [], staff: [] };
  const user = (role, name) => {
    const u = { id: uid(), role, name, email: null, phone: `+62812${String(seq).padStart(8, "0")}` };
    db.users.push(u);
    return u;
  };
  const merchant = (owner, nama, createdAt, over = {}) => {
    const m = {
      id: uid(), owner_user_id: owner?.id ?? null, parent_merchant_id: null,
      nama, alamat: "Jl. Uji", telepon: null, foto_url: null,
      latitude: null, longitude: null, jam_buka: "", jam_tutup: "",
      jam_operasional: null, tutup_sementara_sampai: null,
      tutup_sementara_alasan: null, status: "APPROVED", aktif: true,
      is_open: true, commission_percent: 10, bank_name: "BCA",
      account_number: "1234567890", account_holder: "Pemilik",
      rejection_reason: null, reviewed_at: null,
      created_at: createdAt, updated_at: createdAt, ...over,
    };
    db.merchants.push(m);
    return m;
  };
  // Baris hasil ACCESS_SELECT untuk satu user.
  const accessRow = (m, userId) => {
    const s = db.staff.find(
      (r) => r.merchant_id === m.id && r.user_id === userId && r.status === "ACTIVE",
    );
    const owner = db.users.find((u) => u.id === m.owner_user_id);
    return {
      ...m,
      owner_name: owner?.name ?? null,
      owner_email: owner?.email ?? null,
      owner_phone: owner?.phone ?? null,
      staff_access_id: s?.id ?? null,
      staff_role: s?.role ?? null,
    };
  };
  const staffRow = (s) => {
    const u = db.users.find((x) => x.id === s.user_id);
    const m = db.merchants.find((x) => x.id === s.merchant_id);
    return {
      ...s, user_name: u?.name ?? null, user_phone: u?.phone ?? null,
      user_email: u?.email ?? null, user_role: u?.role ?? null,
      merchant_owner_user_id: m?.owner_user_id ?? null,
      merchant_nama: m?.nama ?? null, merchant_status: m?.status ?? null,
    };
  };
  const queryFn = async (sql, params = []) => {
    if (sql.includes("/*ma:list*/")) {
      const [userId] = params;
      const rows = db.merchants
        .filter((m) => m.owner_user_id === userId ||
          db.staff.some((s) => s.merchant_id === m.id && s.user_id === userId && s.status === "ACTIVE"))
        .sort((a, b) =>
          Number(b.owner_user_id === userId) - Number(a.owner_user_id === userId) ||
          String(a.created_at).localeCompare(String(b.created_at)))
        .map((m) => accessRow(m, userId));
      return { rows };
    }
    if (sql.includes("/*ma:resolve*/")) {
      const [merchantId, userId] = params;
      const m = db.merchants.find((x) => x.id === merchantId &&
        (x.owner_user_id === userId ||
          db.staff.some((s) => s.merchant_id === x.id && s.user_id === userId && s.status === "ACTIVE")));
      return { rows: m ? [accessRow(m, userId)] : [] };
    }
    if (sql.includes("/*ma:staff-list*/")) {
      const [merchantId] = params;
      return { rows: db.staff
        .filter((s) => s.merchant_id === merchantId && s.status === "ACTIVE")
        .map(staffRow) };
    }
    if (sql.includes("/*ma:staff-by-id*/")) {
      const s = db.staff.find((x) => x.id === params[0]);
      return { rows: s ? [staffRow(s)] : [] };
    }
    if (sql.includes("/*ma:staff-grant*/")) {
      const [merchantId, userId, role, invitedBy] = params;
      const active = db.staff.find(
        (s) => s.merchant_id === merchantId && s.user_id === userId && s.status === "ACTIVE",
      );
      if (active) {
        active.role = role;
        active.invited_by = invitedBy;
        return { rows: [{ ...active }] };
      }
      const s = {
        id: uid(), merchant_id: merchantId, user_id: userId, role,
        status: "ACTIVE", invited_by: invitedBy, revoked_by: null,
        revoked_at: null, created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      db.staff.push(s);
      return { rows: [{ ...s }] };
    }
    if (sql.includes("/*ma:staff-role*/")) {
      const s = db.staff.find((x) => x.id === params[0] && x.status === "ACTIVE");
      if (!s) return { rows: [] };
      s.role = params[1];
      return { rows: [{ ...s }] };
    }
    if (sql.includes("/*ma:staff-revoke*/")) {
      const s = db.staff.find((x) => x.id === params[0] && x.status === "ACTIVE");
      if (!s) return { rows: [] };
      s.status = "REVOKED";
      s.revoked_at = new Date().toISOString();
      s.revoked_by = params[1];
      return { rows: [{ ...s }] };
    }
    throw new Error(`query fake tidak dikenal: ${sql.slice(0, 80)}`);
  };
  return { db, user, merchant, queryFn };
}

const { db, user, merchant, queryFn } = fakeDb();
const owner = user("MERCHANT", "Pemilik");
const manager = user("MERCHANT", "Manajer");
const staff = user("MERCHANT", "Staf");
const ownerLain = user("MERCHANT", "Pemilik Lain");
const pelanggan = user("CUSTOMER", "Pelanggan");
const driver = user("DRIVER", "Driver");
// Outlet staf lebih tua dari outlet milik manager sendiri: outlet
// bawaan manager harus outlet miliknya (perilaku lama pemilik).
const outletUtama = merchant(owner, "Warung Utama", "2026-12-01T00:00:00Z");
const cabang = merchant(owner, "Warung Cabang", "2026-12-02T00:00:00Z",
  { parent_merchant_id: outletUtama.id, status: "PENDING" });
const outletLain = merchant(ownerLain, "Warung Orang", "2026-12-01T00:00:00Z");
const outletManager = merchant(manager, "Warung Manajer", "2026-12-03T00:00:00Z");

await grantMerchantStaffAccess(
  { merchantId: outletUtama.id, userId: manager.id, role: "MANAGER", invitedBy: owner.id },
  { queryFn },
);
const staffGrant = await grantMerchantStaffAccess(
  { merchantId: outletUtama.id, userId: staff.id, role: "STAFF", invitedBy: owner.id },
  { queryFn },
);

// ---------- matriks izin murni ----------
for (const izin of ["orders.view", "orders.act", "shop.toggle", "menu.availability"]) {
  cek(`STAFF boleh ${izin}`, canMerchant("STAFF", izin), true);
}
for (const izin of ["menu.manage", "hours.manage", "profile.manage", "promo.manage",
  "reviews.reply", "reports.view", "balance.view", "payouts.view", "bank.manage",
  "branches.manage", "staff.manage"]) {
  cek(`STAFF ditolak ${izin}`, canMerchant("STAFF", izin), false);
}
for (const izin of ["menu.manage", "hours.manage", "profile.manage", "promo.manage",
  "reviews.reply", "reports.view"]) {
  cek(`MANAGER boleh ${izin}`, canMerchant("MANAGER", izin), true);
}
for (const izin of ["balance.view", "payouts.view", "bank.manage",
  "branches.manage", "staff.manage"]) {
  cek(`MANAGER ditolak ${izin}`, canMerchant("MANAGER", izin), false);
}
cek("OWNER boleh semua izin contoh saldo+cabang+staf",
  ["balance.view", "payouts.view", "bank.manage", "branches.manage", "staff.manage"]
    .every((i) => canMerchant("OWNER", i)), true);
cek("urutan peran STAFF<MANAGER<OWNER",
  [merchantRoleAtLeast("STAFF", "MANAGER"), merchantRoleAtLeast("MANAGER", "STAFF"),
   merchantRoleAtLeast("OWNER", "MANAGER"), merchantRoleAtLeast(null, "STAFF")],
  [false, true, true, false]);
cek("izin tak dikenal ditolak", canMerchant("OWNER", "tidak.ada"), false);

// ---------- peran minimum per field ----------
cek("PATCH hanya is_open = STAFF", merchantUpdateMinRole(["is_open"]), "STAFF");
cek("PATCH nama = MANAGER", merchantUpdateMinRole(["nama"]), "MANAGER");
cek("PATCH jam = MANAGER", merchantUpdateMinRole(["jam_operasional"]), "MANAGER");
cek("PATCH rekening = OWNER", merchantUpdateMinRole(["account_number"]), "OWNER");
cek("PATCH is_open+rekening = OWNER",
  merchantUpdateMinRole(["is_open", "bank_name"]), "OWNER");
cek("PATCH menu tersedia saja = STAFF", menuUpdateMinRole(["tersedia"]), "STAFF");
cek("PATCH menu harga = MANAGER", menuUpdateMinRole(["harga"]), "MANAGER");
cek("PATCH menu tersedia+harga = MANAGER",
  menuUpdateMinRole(["tersedia", "harga"]), "MANAGER");

// ---------- resolve + require lewat fake DB ----------
const opts = { queryFn, lang: "id" };
cek("owner resolve OWNER",
  (await resolveMerchantAccess(owner, cabang.id, opts))?.access_role, "OWNER");
cek("manager resolve MANAGER",
  (await resolveMerchantAccess(manager, outletUtama.id, opts))?.access_role, "MANAGER");
cek("staff resolve STAFF",
  (await resolveMerchantAccess(staff, outletUtama.id, opts))?.access_role, "STAFF");
cek("staff outlet cabang (tidak ditugaskan) null",
  await resolveMerchantAccess(staff, cabang.id, opts), null);
cek("anti-IDOR outlet orang lain null",
  await resolveMerchantAccess(owner, outletLain.id, opts), null);

cek("STAFF saldo ditolak 403",
  (await requireMerchantPermission(staff, outletUtama.id, "balance.view", opts)).status, 403);
cek("STAFF rekening ditolak 403",
  (await requireMerchantPermission(staff, outletUtama.id, "bank.manage", opts)).status, 403);
cek("STAFF promo ditolak 403",
  (await requireMerchantPermission(staff, outletUtama.id, "promo.manage", opts)).status, 403);
cek("MANAGER saldo ditolak 403",
  (await requireMerchantPermission(manager, outletUtama.id, "balance.view", opts)).status, 403);
cek("MANAGER pencairan ditolak 403",
  (await requireMerchantPermission(manager, outletUtama.id, "payouts.view", opts)).status, 403);
cek("MANAGER promo lolos",
  (await requireMerchantPermission(manager, outletUtama.id, "promo.manage", opts)).role, "MANAGER");
cek("MANAGER balas ulasan lolos",
  (await requireMerchantPermission(manager, outletUtama.id, "reviews.reply", opts)).role, "MANAGER");
cek("OWNER saldo lolos",
  (await requireMerchantPermission(owner, outletUtama.id, "balance.view", opts)).role, "OWNER");
cek("STAFF order lolos",
  (await requireMerchantPermission(staff, outletUtama.id, "orders.act", opts)).role, "STAFF");
cek("anti-IDOR require outlet lain 404",
  (await requireMerchantAccess(staff, outletLain.id, "STAFF", opts)).status, 404);
cek("anti-IDOR owner outlet lain 404",
  (await requireMerchantAccess(owner, outletLain.id, "STAFF", opts)).status, 404);
cek("merchant_id ngawur 404",
  (await requireMerchantAccess(owner, "bukan-uuid", "STAFF", opts)).status, 404);

// Outlet bawaan: pemilik = outlet miliknya terlama; manager yang juga
// pemilik = outlet miliknya dulu; staf murni = outlet tugasnya.
cek("bawaan owner = outlet utama",
  (await requireMerchantAccess(owner, null, "STAFF", opts)).merchant.id, outletUtama.id);
cek("bawaan manager-pemilik = outlet miliknya",
  (await requireMerchantAccess(manager, null, "STAFF", opts)).merchant.id, outletManager.id);
cek("bawaan staff = outlet tugas",
  (await requireMerchantAccess(staff, null, "STAFF", opts)).merchant.id, outletUtama.id);
cek("daftar outlet owner = utama+cabang",
  (await listAccessibleMerchants(owner, opts)).map((m) => m.nama),
  ["Warung Utama", "Warung Cabang"]);
cek("daftar outlet staff hanya tugasnya",
  (await listAccessibleMerchants(staff, opts)).map((m) => [m.nama, m.access_role]),
  [["Warung Utama", "STAFF"]]);

// ---------- serialisasi per peran ----------
const rowUtama = await resolveMerchantAccess(owner, outletUtama.id, opts);
const serStaff = serializeMerchant(rowUtama, { accessRole: "STAFF" });
cek("serial STAFF tanpa rekening+komisi",
  [serStaff.bank_name, serStaff.account_number_masked, serStaff.commission_percent,
   serStaff.owner_phone],
  [null, null, null, null]);
const serManager = serializeMerchant(rowUtama, { accessRole: "MANAGER" });
cek("serial MANAGER tanpa rekening, komisi tampil",
  [serManager.bank_name, serManager.account_number_masked, serManager.commission_percent],
  [null, null, 10]);
const serOwner = serializeMerchant(rowUtama, { accessRole: "OWNER" });
cek("serial OWNER rekening tersamar",
  [serOwner.bank_name, serOwner.account_number_masked], ["BCA", "****7890"]);

// ---------- undangan: keputusan + validasi ----------
cek("terima undangan nomor baru = create", staffInviteDecision(null), "create");
cek("terima undangan akun merchant = grant", staffInviteDecision(manager), "grant");
cek("terima undangan pelanggan = conflict", staffInviteDecision(pelanggan), "conflict");
cek("terima undangan driver = conflict", staffInviteDecision(driver), "conflict");
// Bug 5: undangan pending hanya nomor+peran; nama diisi penerima
// saat menerima undangan lewat OTP, bukan oleh pengundang.
cek("validasi undangan normalisasi HP+peran (tanpa nama)",
  validateStaffInvite({ phone: "081234567890", name: "Budi", role: "staff" }).value,
  { phone: "+6281234567890", role: "STAFF" });
cek("validasi undangan peran OWNER ditolak",
  validateStaffInvite({ phone: "081234567890", role: "OWNER" }).error.code, "INVALID_ROLE");

// Grant ulang orang yang sama = peran berubah, bukan baris dobel.
await grantMerchantStaffAccess(
  { merchantId: outletUtama.id, userId: staff.id, role: "STAFF", invitedBy: owner.id },
  { queryFn },
);
cek("grant ulang tidak dobel",
  (await listMerchantStaff(outletUtama.id, opts)).length, 2);

// Ubah peran STAFF -> MANAGER langsung berlaku.
await updateMerchantStaffRole(staffGrant.id, "MANAGER", { queryFn });
cek("naik MANAGER promo lolos",
  (await requireMerchantPermission(staff, outletUtama.id, "promo.manage", opts)).role, "MANAGER");
await updateMerchantStaffRole(staffGrant.id, "STAFF", { queryFn });

// Cabut akses: request berikutnya langsung ditolak.
cek("sebelum cabut staff lolos order",
  (await requireMerchantPermission(staff, outletUtama.id, "orders.view", opts)).role, "STAFF");
const revoked = await revokeMerchantStaffAccess(staffGrant.id, owner.id, { queryFn });
cek("cabut menghasilkan REVOKED", revoked.status, "REVOKED");
cek("sesudah cabut langsung 404",
  (await requireMerchantAccess(staff, outletUtama.id, "STAFF", opts)).status, 404);
cek("sesudah cabut daftar outlet kosong",
  (await listAccessibleMerchants(staff, opts)).length, 0);
cek("cabut dua kali null",
  await revokeMerchantStaffAccess(staffGrant.id, owner.id, { queryFn }), null);
// Undang ulang sesudah dicabut = baris aktif baru, akses kembali.
await grantMerchantStaffAccess(
  { merchantId: outletUtama.id, userId: staff.id, role: "STAFF", invitedBy: owner.id },
  { queryFn },
);
cek("undang ulang sesudah cabut lolos lagi",
  (await requireMerchantAccess(staff, outletUtama.id, "STAFF", opts)).role, "STAFF");

// ---------- validasi cabang ----------
cek("cabang salin rekening+jam valid",
  validateBranchInput({
    nama: "Cabang Baru", alamat: "Jl. Cabang", copy_bank: "true", copy_hours: "true",
  }).value.copyBank, true);
cek("cabang tanpa rekening ditolak",
  validateBranchInput({ nama: "Cabang", alamat: "Jl. X" }).error.key,
  "srv.merchant.bank_required");
cek("cabang rekening lengkap valid",
  validateBranchInput({
    nama: "Cabang", alamat: "Jl. X", bank_name: "BRI",
    account_number: "1234 5678", account_holder: "Pemilik",
  }).value.accountNumber, "12345678");
cek("cabang jam sendiri valid",
  validateBranchInput({
    nama: "Cabang", alamat: "Jl. X", copy_bank: true,
    jam_operasional: JSON.stringify({ 1: { buka: "08:00", tutup: "21:00" } }),
  }).value.jamOperasional["1"], { buka: "08:00", tutup: "21:00" });
cek("cabang jam rusak ditolak",
  validateBranchInput({
    nama: "Cabang", alamat: "Jl. X", copy_bank: true, jam_operasional: "{rusak",
  }).error.key, "srv.merchant.jam_operasional_invalid");
cek("cabang tanpa nama ditolak",
  validateBranchInput({ alamat: "Jl. X", copy_bank: true }).error.key,
  "srv.merchant.name_required");

console.log(`\n${total - gagal}/${total} cek lolos${gagal ? `, ${gagal} GAGAL` : ""}.`);
if (gagal > 0) process.exit(1);
