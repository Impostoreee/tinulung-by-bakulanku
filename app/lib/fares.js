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
// LAYANAN BARU — prioritas tinggi Gojek (DIPUTUSKAN 10 Des 2026):
//   T-Bike Comfort = 1,05x total T-Bike (motor besar: NMAX, PCX, Aerox,
//   ADV, Vario 160, dsb.). Karena base/perKm disimpan integer, nilai
//   1,05x dibulatkan ke rupiah terdekat: dasar 5.250, 2.363/km, 2.205/km
//   setelah 10 km — totalnya selisih MAKS Rp5 dari 1,05x persis
//   (5 km Rp17.065 vs Rp17.063; 10 km Rp28.880 vs Rp28.875;
//   33,9 km Rp81.580 vs Rp81.575). Hanya total yang tampil ke pelanggan.
//   T-Delivere Hemat (Same Day) = 70% total Delivery Motor: dasar 2.100,
//   945/km, 882/km setelah 10 km. Batas WAJIB: maks 5 kg, maks 15 km
//   (ditegakkan server saat order dibuat; tanpa batching di v1).
//   T-Mart (belanja harian): ongkir = tarif Delivery Motor persis.
//   T-Shop (personal shopper): ongkir = tarif Delivery Motor + biaya
//   belanja Rp5.000 (dilebur ke dasar: 8.000). Harga barang dibayar
//   pelanggan ke driver saat barang diterima (tunai, v1) — tanpa escrow.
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
// Batas jarak MAKSIMAL per layanan (DIPUTUSKAN Andrea 11 Des 2026
// 04:26 WIB, demi keselamatan driver & penumpang):
//   T-Bike & T-Car (semua varian): 300 km.
//   T-Delivere Motor & Mobil: 300 km.
//   T-Delivere Hemat (Same Day): tetap 15 km (aturan lama 10 Des,
//   produk hemat 5 kg) — lebih ketat dari 300 km, jadi tetap berlaku.
//   T-Mart, T-Shop, T-Food: 100 km.
//   T-Delivere Pickup/Box/Truck (baru): 500 km — BELUM dibuat, butuh
//   tarif Andrea dulu (tidak dikarang di sini).
// Ditegakkan server (orders route, kode DISTANCE_LIMIT) + klien
// (kartu layanan nonaktif + pesan validasi di langkah 4).
export const SERVICES = [
  {
    id: "motor",
    name: "T-Bike",
    variant: "Ojek Motor",
    kind: "Penumpang",
    desc: "Paling lincah untuk ke kampus, kantor, stasiun, pasar, dan aktivitas harian di dalam kota.",
    desc_en: "The quickest way to campus, office, station, market, and daily activities around town.",
    meta: "1 penumpang",
    base: 5000,
    perKm: 2250,
    tierKm: 10,
    perKmAfter: 2100,
    maxDistanceKm: 300,
  },
  {
    id: "bike_comfort",
    name: "T-Bike",
    variant: "Motor Comfort",
    kind: "Penumpang",
    desc: "Motor besar (NMAX, PCX, Aerox, ADV, Vario 160) — jok lebih lebar dan nyaman untuk perjalanan jauh. Hanya driver motor besar.",
    desc_en: "Big bike (NMAX, PCX, Aerox, ADV, Vario 160) — wider seat, more comfortable for long trips. Big-bike drivers only.",
    meta: "Motor besar · 1 penumpang",
    base: 5250,
    perKm: 2363,
    tierKm: 10,
    perKmAfter: 2205,
    maxDistanceKm: 300,
  },
  {
    id: "hemat",
    name: "T-Car",
    variant: "Mobil Hemat",
    kind: "Penumpang",
    desc: "Pilihan utama mobil untuk harian — kantor, stasiun, antar keluarga, dan perjalanan antarkabupaten.",
    desc_en: "The go-to car for daily trips — office, station, family rides, and inter-regency travel.",
    meta: "Maks. 4 penumpang",
    base: 11000,
    perKm: 3900,
    tierKm: 10,
    perKmAfter: 3600,
    maxDistanceKm: 300,
  },
  {
    id: "xl",
    name: "T-Car",
    variant: "Mobil XL",
    kind: "Penumpang",
    desc: "Kabin lebih lega untuk rombongan sampai 6 penumpang, keluarga besar, atau barang bawaan banyak.",
    desc_en: "Roomier cabin for groups of up to 6 passengers, big families, or lots of luggage.",
    meta: "Maks. 6 penumpang",
    base: 13200,
    perKm: 4680,
    tierKm: 10,
    perKmAfter: 4320,
    maxDistanceKm: 300,
  },
  {
    id: "dmotor",
    name: "T-Delivere",
    variant: "Delivery Motor",
    kind: "Delivery",
    desc: "Driver belikan makanan, belanjaan, obat, atau antar paket kecil dengan motor. Harga barang dibayar terpisah sesuai struk.",
    desc_en: "Driver buys food, groceries, or medicine for you, or delivers small parcels by motorbike. Goods are paid separately as per receipt.",
    meta: "Beli / belanja / paket kecil",
    base: 3000,
    perKm: 1350,
    tierKm: 10,
    perKmAfter: 1260,
    maxDistanceKm: 300,
  },
  {
    id: "dmobil",
    name: "T-Delivere",
    variant: "Delivery Mobil",
    kind: "Delivery",
    desc: "Untuk belanjaan besar, paket usaha, dan barang yang tidak muat di motor.",
    desc_en: "For big shopping, business parcels, and goods that don't fit on a motorbike.",
    meta: "Belanja besar / paket usaha",
    base: 8250,
    perKm: 2925,
    tierKm: 10,
    perKmAfter: 2700,
    maxDistanceKm: 300,
  },
  {
    id: "dhemat",
    name: "T-Delivere",
    variant: "Delivery Hemat",
    kind: "Delivery",
    desc: "Kirim paket hemat — sampai di hari yang sama (6–8 jam, bukan instan). Maks. berat 5 kg dan maks. jarak 15 km.",
    desc_en: "Budget parcel delivery — arrives the same day (6–8 hours, not instant). Max. weight 5 kg and max. distance 15 km.",
    meta: "Same Day · maks 5 kg · maks 15 km",
    base: 2100,
    perKm: 945,
    tierKm: 10,
    perKmAfter: 882,
    maxDistanceKm: 15,
    maxWeightKg: 5,
  },
//   T-Delivere Pickup/Box/Van/Engkel/CDD/Fuso (DIPUTUSKAN Andrea 11 Des
//   2026 04:48 WIB): tarif dihitung Rexxy dari contoh harga Deliveree
//   (rute 153 km + rute 8 km dalam kota, deliveree.com), dipasang 10%
//   DI BAWAH Deliveree. Bagi hasil layanan ini KHUSUS: 10% untuk
//   Tinulung (field commission), 90% driver — layanan lain tetap 5%.
//   Maks. jarak 500 km (aturan Andrea 11 Des 04:26 WIB). Driver wajib
//   punya kendaraan sejenis (daftar + dispatch, lihat
//   tinulung-dispatch.js); tanpa itu order bisa jatuh ke driver salah.
  {
    id: "dpickup",
    name: "T-Delivere",
    variant: "Pickup",
    kind: "Delivery",
    desc: "Bak terbuka untuk pindahan, material bangunan, dan barang besar sampai 1.000 kg.",
    desc_en: "Open-bed pickup for house moves, building materials, and large goods up to 1,000 kg.",
    meta: "Bak terbuka · maks. 1.000 kg",
    base: 50000,
    perKm: 5500,
    tierKm: 10,
    perKmAfter: 5000,
    commission: 10,
    maxDistanceKm: 500,
  },
  {
    id: "dbox",
    name: "T-Delivere",
    variant: "Small Box",
    kind: "Delivery",
    desc: "Box tertutup anti hujan untuk barang sampai 800 kg — elektronik, dokumen, dan paket usaha.",
    desc_en: "Weatherproof closed box for goods up to 800 kg — electronics, documents, and business parcels.",
    meta: "Box tertutup · maks. 800 kg",
    base: 50000,
    perKm: 6100,
    tierKm: 10,
    perKmAfter: 5500,
    commission: 10,
    maxDistanceKm: 500,
  },
  {
    id: "dvan",
    name: "T-Delivere",
    variant: "Van",
    kind: "Delivery",
    desc: "Van tertutup untuk barang sampai 720 kg — muat banyak, tetap lincah di jalan kota.",
    desc_en: "Closed van for goods up to 720 kg — roomy, yet nimble on city roads.",
    meta: "Van tertutup · maks. 720 kg",
    base: 40000,
    perKm: 5500,
    tierKm: 10,
    perKmAfter: 5000,
    commission: 10,
    maxDistanceKm: 500,
  },
  {
    id: "dcde",
    name: "T-Delivere",
    variant: "Engkel (CDE)",
    kind: "Delivery",
    desc: "Truk engkel 4 roda untuk muatan sampai 2.200 kg — pindahan dan kirim barang usaha.",
    desc_en: "4-wheel engkel truck for loads up to 2,200 kg — house moves and business deliveries.",
    meta: "Engkel 4 roda · maks. 2.200 kg",
    base: 185000,
    perKm: 6100,
    tierKm: 10,
    perKmAfter: 5500,
    commission: 10,
    maxDistanceKm: 500,
  },
  {
    id: "dcdd",
    name: "T-Delivere",
    variant: "CDD",
    kind: "Delivery",
    desc: "Truk engkel ganda 6 roda untuk muatan sampai 4.000 kg — distribusi dan pindahan besar.",
    desc_en: "6-wheel double-engkel truck for loads up to 4,000 kg — distribution and big moves.",
    meta: "Engkel ganda · maks. 4.000 kg",
    base: 390000,
    perKm: 6300,
    tierKm: 10,
    perKmAfter: 5700,
    commission: 10,
    maxDistanceKm: 500,
  },
  {
    id: "dfuso",
    name: "T-Delivere",
    variant: "Fuso",
    kind: "Delivery",
    desc: "Truk Fuso untuk muatan berat sampai 8.000 kg — proyek, material, dan distribusi besar.",
    desc_en: "Fuso truck for heavy loads up to 8,000 kg — projects, materials, and large distribution.",
    meta: "Truk Fuso · maks. 8.000 kg",
    base: 970000,
    perKm: 8000,
    tierKm: 10,
    perKmAfter: 7200,
    commission: 10,
    maxDistanceKm: 500,
  },
  {
    id: "tmart",
    name: "T-Mart",
    variant: "Belanja harian",
    kind: "Belanja",
    desc: "Belanja kebutuhan harian di Alfamart, Indomaret, atau pasar — driver belanja lalu antar. Harga barang dibayar terpisah saat barang diterima.",
    desc_en: "Daily shopping at Alfamart, Indomaret, or the market — the driver shops and delivers. Goods are paid separately on delivery.",
    meta: "Toko ditunjuk pelanggan",
    base: 3000,
    perKm: 1350,
    tierKm: 10,
    perKmAfter: 1260,
    shopping: true,
    maxDistanceKm: 100,
  },
  {
    id: "tshop",
    name: "T-Shop",
    variant: "Personal shopper",
    kind: "Belanja",
    desc: "Driver belikan barang apa pun dari toko mana pun yang kamu tunjuk. Ongkir sudah termasuk biaya belanja Rp5.000; harga barang dibayar terpisah saat barang diterima.",
    desc_en: "Driver buys anything from any store you choose. The fare already includes the Rp5,000 shopping fee; goods are paid separately on delivery.",
    meta: "Toko apa pun · biaya belanja Rp5.000",
    base: 8000,
    perKm: 1350,
    tierKm: 10,
    perKmAfter: 1260,
    shopping: true,
    maxDistanceKm: 100,
  },
  {
    id: "tfood",
    name: "T-Food",
    variant: "Pemesanan makanan",
    kind: "Makanan",
    desc: "Pesan makanan dari warung, resto, dan kafe di Karesidenan Madiun — diantar hangat ke alamatmu.",
    desc_en: "Order food from stalls, restaurants, and cafés in Karesidenan Madiun — delivered warm to your door.",
    meta: "Pesan makanan",
    comingSoon: true,
    base: 3000,
    perKm: 1800,
    tierKm: 10,
    perKmAfter: 1600,
    maxDistanceKm: 100,
  },
];

// Biaya jasa aplikasi (DIPUTUSKAN Andrea 11 Des 2026: "tambahkan Rp2.000
// seperti contoh"): Rp2.000 flat per order, semua layanan, ditambahkan
// SETELAH diskon voucher (total_fare = tarif - diskon + 2000). 100% ke
// Tinulung — driver TIDAK mendapat bagian dari biaya ini (bagi hasil
// driver dihitung dari total_fare - 2000). totalFare() di bawah ini
// adalah tarif perjalanan TANPA biaya; tempat yang menampilkan harga ke
// pelanggan HARUS menambahkan APP_FEE supaya yang tampil = yang dibayar.
export const APP_FEE = 2000;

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

// Layanan yang wajib foto bukti (aturan Andrea 11 Des 2026, migrasi
// 018): T-Delivere, T-Shop, T-Mart, T-Food. Ditaruh di sini (modul
// murni tanpa dependensi server) supaya bisa dipakai komponen klien
// (dashboard driver, admin) tanpa menarik driver database `pg` ke
// bundle browser.
export const PHOTO_REQUIRED_SERVICE_TYPES = ["T-Delivere", "T-Shop", "T-Mart", "T-Food"];
export function orderNeedsPhotos(serviceType) {
  return PHOTO_REQUIRED_SERVICE_TYPES.includes(String(serviceType || ""));
}

// Layanan antar penumpang (bukan barang): T-Bike & T-Car, semua varian.
// Di dashboard driver, tombol mulai perjalanan untuk layanan ini
// berbunyi "Sudah sama penumpang" (Andrea, 11 Des 2026) — driver
// memastikan penumpang sudah naik sebelum berangkat; transisi status
// tetap ARRIVED → IN_TRIP seperti biasa, tanpa status baru.
export const PASSENGER_SERVICE_TYPES = ["T-Bike", "T-Car"];
export function orderIsPassenger(serviceType) {
  return PASSENGER_SERVICE_TYPES.includes(String(serviceType || ""));
}export const REGIONS = [
  { code: "Md", name: "Kota Madiun", desc: "Pusat layanan · cakupan penuh" },
  { code: "Md", name: "Kab. Madiun", desc: "Mejayan, Dolopo, Geger & sekitarnya" },
  { code: "Mg", name: "Magetan", desc: "Magetan kota, Maospati, Sarangan" },
  { code: "Ng", name: "Ngawi", desc: "Ngawi kota, Paron, Mantingan" },
  { code: "Po", name: "Ponorogo", desc: "Ponorogo kota, Jenangan, Babadan" },
  { code: "Pc", name: "Pacitan", desc: "Pacitan kota & jalur selatan" },
];
