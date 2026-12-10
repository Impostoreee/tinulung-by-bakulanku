// Tarif internal Tinulung — dipakai HANYA untuk menghitung total.
// JANGAN tampilkan rincian tarif ke pelanggan di UI mana pun.
// Tarif BERTINGKAT di bawah Gojek (DIPUTUSKAN 10 Des 2026, menggantikan
// tarif bertingkat 008: tarif lama masih lebih mahal dari Gojek di 5 dan
// 10 km). Patokan Gojek Madiun Zona I: GoRide ~Rp5.000+Rp2.300/km,
// GoCar ~Rp12.000+Rp4.000/km (cocok dengan harga terukur 33,9 km:
// GoRide Rp83.000, GoCar Rp148.000). Tarif baru ini di bawah Gojek di
// semua jarak 5/10/33,9/109,7/147,6 km.
// total = base + perKm * min(jarak, 10 km) + perKmAfter * max(jarak - 10 km, 0),
// dibulatkan ke rupiah terdekat. 10 km pertama pakai tarif baru;
// setelah 10 km per-km lebih murah supaya trip antarkota bersaing.
// Mobil XL = 1,2x total Mobil Hemat; Delivery Motor = 60% total T-Bike;
// Delivery Mobil = 75% total Mobil Hemat (sudah dihitung ke perKmAfter).
// Delivery Motor diubah 70% -> 60% (DIPUTUSKAN 10 Des 2026) supaya di bawah
// GoSend Madiun (Rp2.000/km, minimum Rp10.000) di semua jarak.
// T-Food (ongkir antar makanan) DIPUTUSKAN 10 Des 2026 di bawah GoFood
// Madiun Zona I (~Rp2.300/km + layanan Rp2.500 + jasa aplikasi ~Rp3.000):
// dasar Rp3.000 + Rp1.800/km, lalu Rp1.600/km setelah 10 km.
// Nilai T-Food SUDAH terdefinisi di bawah (base/perKm/perKmAfter) tapi
// layanan tetap comingSoon: totalFare() mengembalikan null untuknya dan
// semua UI tetap menampilkan "Segera" / "Tarif menyusul" /
// "Belum bisa dipesan" — T-Food BELUM bisa dipesan (belum ada merchant).
// Nama utama layanan: T-Bike (Motor), T-Car (Mobil), T-Delivere (Antar paket),
// T-Food (Pemesanan makanan). Nama lama tetap disimpan di `variant` sebagai
// penjelasan di bawah nama baru. T-Food belum punya tarif (comingSoon).
export const SERVICES = [
  {
    id: "motor",
    name: "T-Bike",
    variant: "Ojek Motor",
    kind: "Penumpang",
    desc: "Paling lincah untuk ke kampus, kantor, stasiun, pasar, dan aktivitas harian di dalam kota.",
    meta: "1 penumpang",
    base: 5000,
    perKm: 2250,
    tierKm: 10,
    perKmAfter: 2100,
  },
  {
    id: "hemat",
    name: "T-Car",
    variant: "Mobil Hemat",
    kind: "Penumpang",
    desc: "Pilihan utama mobil untuk harian — kantor, stasiun, antar keluarga, dan perjalanan antarkabupaten.",
    meta: "Maks. 4 penumpang",
    base: 11000,
    perKm: 3900,
    tierKm: 10,
    perKmAfter: 3600,
  },
  {
    id: "xl",
    name: "T-Car",
    variant: "Mobil XL",
    kind: "Penumpang",
    desc: "Kabin lebih lega untuk rombongan sampai 6 penumpang, keluarga besar, atau barang bawaan banyak.",
    meta: "Maks. 6 penumpang",
    base: 13200,
    perKm: 4680,
    tierKm: 10,
    perKmAfter: 4320,
  },
  {
    id: "dmotor",
    name: "T-Delivere",
    variant: "Delivery Motor",
    kind: "Delivery",
    desc: "Driver belikan makanan, belanjaan, obat, atau antar paket kecil dengan motor. Harga barang dibayar terpisah sesuai struk.",
    meta: "Beli / belanja / paket kecil",
    base: 3000,
    perKm: 1350,
    tierKm: 10,
    perKmAfter: 1260,
  },
  {
    id: "dmobil",
    name: "T-Delivere",
    variant: "Delivery Mobil",
    kind: "Delivery",
    desc: "Untuk belanjaan besar, paket usaha, dan barang yang tidak muat di motor.",
    meta: "Belanja besar / paket usaha",
    base: 8250,
    perKm: 2925,
    tierKm: 10,
    perKmAfter: 2700,
  },
  {
    id: "tfood",
    name: "T-Food",
    variant: "Pemesanan makanan",
    kind: "Makanan",
    desc: "Pesan makanan dari warung, resto, dan kafe di Karesidenan Madiun — diantar hangat ke alamatmu.",
    meta: "Pesan makanan",
    comingSoon: true,
    base: 3000,
    perKm: 1800,
    tierKm: 10,
    perKmAfter: 1600,
  },
];

export function totalFare(service, km) {
  if (!service || service.comingSoon || service.base == null || service.perKm == null) return null;
  const distance = Math.max(0, Number(km) || 0);
  const tierKm = Number(service.tierKm ?? 10);
  const perKmAfter = Number(service.perKmAfter ?? service.perKm);
  const firstLeg = Math.min(distance, tierKm);
  const restLeg = Math.max(0, distance - tierKm);
  return Math.round(service.base + service.perKm * firstLeg + perKmAfter * restLeg);
}

export function rupiah(n) {
  return "Rp" + new Intl.NumberFormat("id-ID").format(n);
}

export const DASHBOARD_URL = "https://ordertinulung.bakulanku.web.id";
export const REGIONS = [
  { code: "Md", name: "Kota Madiun", desc: "Pusat layanan · cakupan penuh" },
  { code: "Md", name: "Kab. Madiun", desc: "Mejayan, Dolopo, Geger & sekitarnya" },
  { code: "Mg", name: "Magetan", desc: "Magetan kota, Maospati, Sarangan" },
  { code: "Ng", name: "Ngawi", desc: "Ngawi kota, Paron, Mantingan" },
  { code: "Po", name: "Ponorogo", desc: "Ponorogo kota, Jenangan, Babadan" },
  { code: "Pc", name: "Pacitan", desc: "Pacitan kota & jalur selatan" },
];
