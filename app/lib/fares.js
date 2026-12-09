// Tarif internal Tinulung — dipakai HANYA untuk menghitung total.
// JANGAN tampilkan rincian tarif ke pelanggan di UI mana pun.
// Total yang tampil = base + perKm * jarak, dibulatkan ke rupiah terdekat.
export const SERVICES = [
  {
    id: "motor",
    name: "Ojek Motor",
    kind: "Penumpang",
    desc: "Paling lincah untuk ke kampus, kantor, stasiun, pasar, dan aktivitas harian di dalam kota.",
    meta: "1 penumpang",
    base: 6160,
    perKm: 2640,
  },
  {
    id: "hemat",
    name: "Mobil Hemat",
    kind: "Penumpang",
    desc: "Pilihan utama mobil untuk harian — kantor, stasiun, antar keluarga, dan perjalanan antarkabupaten.",
    meta: "Maks. 4 penumpang",
    base: 11440,
    perKm: 6160,
  },
  {
    id: "xl",
    name: "Mobil XL",
    kind: "Penumpang",
    desc: "Kabin lebih lega untuk rombongan sampai 6 penumpang, keluarga besar, atau barang bawaan banyak.",
    meta: "Maks. 6 penumpang",
    base: 13728,
    perKm: 7392,
  },
  {
    id: "dmotor",
    name: "Delivery Motor",
    kind: "Delivery",
    desc: "Driver belikan makanan, belanjaan, obat, atau antar paket kecil dengan motor. Harga barang dibayar terpisah sesuai struk.",
    meta: "Beli / belanja / paket kecil",
    base: 4312,
    perKm: 1848,
  },
  {
    id: "dmobil",
    name: "Delivery Mobil",
    kind: "Delivery",
    desc: "Untuk belanjaan besar, paket usaha, dan barang yang tidak muat di motor.",
    meta: "Belanja besar / paket usaha",
    base: 8580,
    perKm: 4620,
  },
];

export function totalFare(service, km) {
  return Math.round(service.base + service.perKm * km);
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
