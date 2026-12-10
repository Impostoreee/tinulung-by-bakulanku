// Tarif internal Tinulung — dipakai HANYA untuk menghitung total.
// JANGAN tampilkan rincian tarif ke pelanggan di UI mana pun.
// Tarif BERTINGKAT (DIPUTUSKAN 10 Des 2026, menggantikan Nujek x80% lurus):
// total = base + perKm * min(jarak, 10 km) + perKmAfter * max(jarak - 10 km, 0),
// dibulatkan ke rupiah terdekat. 10 km pertama pakai tarif lama;
// setelah 10 km per-km lebih murah supaya trip antarkota bersaing.
// Mobil XL = 1,2x total Mobil Hemat; Delivery Motor = 70% total T-Bike;
// Delivery Mobil = 75% total Mobil Hemat (sudah dihitung ke perKmAfter).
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
    base: 6160,
    perKm: 2640,
    tierKm: 10,
    perKmAfter: 1900,
  },
  {
    id: "hemat",
    name: "T-Car",
    variant: "Mobil Hemat",
    kind: "Penumpang",
    desc: "Pilihan utama mobil untuk harian — kantor, stasiun, antar keluarga, dan perjalanan antarkabupaten.",
    meta: "Maks. 4 penumpang",
    base: 11440,
    perKm: 6160,
    tierKm: 10,
    perKmAfter: 3200,
  },
  {
    id: "xl",
    name: "T-Car",
    variant: "Mobil XL",
    kind: "Penumpang",
    desc: "Kabin lebih lega untuk rombongan sampai 6 penumpang, keluarga besar, atau barang bawaan banyak.",
    meta: "Maks. 6 penumpang",
    base: 13728,
    perKm: 7392,
    tierKm: 10,
    perKmAfter: 3840,
  },
  {
    id: "dmotor",
    name: "T-Delivere",
    variant: "Delivery Motor",
    kind: "Delivery",
    desc: "Driver belikan makanan, belanjaan, obat, atau antar paket kecil dengan motor. Harga barang dibayar terpisah sesuai struk.",
    meta: "Beli / belanja / paket kecil",
    base: 4312,
    perKm: 1848,
    tierKm: 10,
    perKmAfter: 1330,
  },
  {
    id: "dmobil",
    name: "T-Delivere",
    variant: "Delivery Mobil",
    kind: "Delivery",
    desc: "Untuk belanjaan besar, paket usaha, dan barang yang tidak muat di motor.",
    meta: "Belanja besar / paket usaha",
    base: 8580,
    perKm: 4620,
    tierKm: 10,
    perKmAfter: 2400,
  },
  {
    id: "tfood",
    name: "T-Food",
    variant: "Pemesanan makanan",
    kind: "Makanan",
    desc: "Pesan makanan dari warung, resto, dan kafe di Karesidenan Madiun — diantar hangat ke alamatmu.",
    meta: "Pesan makanan",
    comingSoon: true,
    base: null,
    perKm: null,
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
