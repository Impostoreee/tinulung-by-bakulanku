// Katalog layanan PUBLIK Tinulung — aman terkirim ke browser pelanggan.
// Paket F (temuan 35, 11 Des 2026): base/perKm/perKmAfter/komisi TIDAK
// ada di file ini dan TIDAK BOLEH ditambahkan. Rumus tarif resmi hanya
// di server (app/lib/tinulung-fare.js, baca DB + fallback); pelanggan
// hanya menerima TOTAL lewat POST/GET /api/tinulung/fare-quote
// (helper klien: app/lib/fare-quote-client.js).
// Field di sini hanya yang memang tampil/validasi di UI: id, nama,
// varian, jenis, deskripsi, meta, batas jarak/berat, flag belanja.
// Batas jarak tetap ditegakkan ulang server saat order dibuat.
// comingSoon (1 Jan 2027, Diioskyy): fokus sementara hanya T-Bike
// dan T-Car, jadi semua varian T-Delivere, T-Food, T-Mart, dan
// T-Shop ditandai comingSoon — tampil abu-abu berlabel "Coming
// Soon" dan tidak bisa dipesan dari UI customer (wizard, katalog,
// kalkulator, fare-quote). Layanan/tarif/rutenya tidak dihapus;
// untuk membuka lagi, hapus flag comingSoon varian itu.
export const SERVICES_PUBLIC = [
  {
    "id": "motor",
    "name": "T-Bike",
    "variant": "Ojek Motor",
    "kind": "Penumpang",
    "desc": "Paling lincah untuk ke kampus, kantor, stasiun, pasar, dan aktivitas harian di dalam kota.",
    "desc_en": "The quickest way to campus, office, station, market, and daily activities around town.",
    "meta": "1 penumpang",
    "maxDistanceKm": 300
  },
  {
    "id": "motor_hemat",
    "name": "T-Bike",
    "variant": "Ojek Motor Hemat",
    "kind": "Penumpang",
    "desc": "Tier Hemat T-Bike: 10% lebih murah dari Cepat, driver motor standar yang sama.",
    "desc_en": "T-Bike Hemat tier: 10% cheaper than Cepat, same standard bike drivers.",
    "meta": "1 penumpang",
    "maxDistanceKm": 300,
    "tierOnly": true
  },
  {
    "id": "car_hemat",
    "name": "T-Car",
    "variant": "Mobil Hemat Tier",
    "kind": "Penumpang",
    "desc": "Tier Hemat T-Car: 10% lebih murah dari Cepat, mobil biasa yang sama.",
    "desc_en": "T-Car Hemat tier: 10% cheaper than Cepat, same regular cars.",
    "meta": "Maks. 4 penumpang",
    "maxDistanceKm": 300,
    "tierOnly": true
  },
  {
    "id": "bike_comfort",
    "name": "T-Bike",
    "variant": "Motor Comfort",
    "kind": "Penumpang",
    "desc": "Motor besar (NMAX, PCX, Aerox, ADV, Vario 160) — jok lebih lebar dan nyaman untuk perjalanan jauh. Hanya driver motor besar.",
    "desc_en": "Big bike (NMAX, PCX, Aerox, ADV, Vario 160) — wider seat, more comfortable for long trips. Big-bike drivers only.",
    "meta": "Motor besar · 1 penumpang",
    "maxDistanceKm": 300
  },
  {
    "id": "hemat",
    "name": "T-Car",
    "variant": "Mobil Hemat",
    "kind": "Penumpang",
    "desc": "Pilihan utama mobil untuk harian — kantor, stasiun, antar keluarga, dan perjalanan antarkabupaten.",
    "desc_en": "The go-to car for daily trips — office, station, family rides, and inter-regency travel.",
    "meta": "Maks. 4 penumpang",
    "maxDistanceKm": 300
  },
  {
    "id": "xl",
    "name": "T-Car",
    "variant": "Mobil XL",
    "kind": "Penumpang",
    "desc": "Kabin lebih lega untuk rombongan sampai 6 penumpang, keluarga besar, atau barang bawaan banyak.",
    "desc_en": "Roomier cabin for groups of up to 6 passengers, big families, or lots of luggage.",
    "meta": "Maks. 6 penumpang",
    "maxDistanceKm": 300
  },
  {
    "id": "dmotor",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Delivery Motor",
    "kind": "Delivery",
    "desc": "Driver belikan makanan, belanjaan, obat, atau antar paket kecil dengan motor. Harga barang dibayar terpisah sesuai struk.",
    "desc_en": "Driver buys food, groceries, or medicine for you, or delivers small parcels by motorbike. Goods are paid separately as per receipt.",
    "meta": "Beli / belanja / paket kecil",
    "maxDistanceKm": 300
  },
  {
    "id": "dmobil",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Delivery Mobil",
    "kind": "Delivery",
    "desc": "Untuk belanjaan besar, paket usaha, dan barang yang tidak muat di motor.",
    "desc_en": "For big shopping, business parcels, and goods that don't fit on a motorbike.",
    "meta": "Belanja besar / paket usaha",
    "maxDistanceKm": 300
  },
  {
    "id": "dhemat",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Delivery Hemat",
    "kind": "Delivery",
    "desc": "Kirim paket hemat — sampai di hari yang sama (6–8 jam, bukan instan). Maks. berat 5 kg dan maks. jarak 15 km.",
    "desc_en": "Budget parcel delivery — arrives the same day (6–8 hours, not instant). Max. weight 5 kg and max. distance 15 km.",
    "meta": "Same Day · maks 5 kg · maks 15 km",
    "maxDistanceKm": 15,
    "maxWeightKg": 5
  },
  {
    "id": "dpickup",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Pickup",
    "kind": "Delivery",
    "desc": "Bak terbuka untuk pindahan, material bangunan, dan barang besar sampai 1.000 kg.",
    "desc_en": "Open-bed pickup for house moves, building materials, and large goods up to 1,000 kg.",
    "meta": "Bak terbuka · maks. 1.000 kg",
    "maxDistanceKm": 500
  },
  {
    "id": "dbox",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Small Box",
    "kind": "Delivery",
    "desc": "Box tertutup anti hujan untuk barang sampai 800 kg — elektronik, dokumen, dan paket usaha.",
    "desc_en": "Weatherproof closed box for goods up to 800 kg — electronics, documents, and business parcels.",
    "meta": "Box tertutup · maks. 800 kg",
    "maxDistanceKm": 500
  },
  {
    "id": "dvan",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Van",
    "kind": "Delivery",
    "desc": "Van tertutup untuk barang sampai 720 kg — muat banyak, tetap lincah di jalan kota.",
    "desc_en": "Closed van for goods up to 720 kg — roomy, yet nimble on city roads.",
    "meta": "Van tertutup · maks. 720 kg",
    "maxDistanceKm": 500
  },
  {
    "id": "dcde",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Engkel (CDE)",
    "kind": "Delivery",
    "desc": "Truk engkel 4 roda untuk muatan sampai 2.200 kg — pindahan dan kirim barang usaha.",
    "desc_en": "4-wheel engkel truck for loads up to 2,200 kg — house moves and business deliveries.",
    "meta": "Engkel 4 roda · maks. 2.200 kg",
    "maxDistanceKm": 500
  },
  {
    "id": "dcdd",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "CDD",
    "kind": "Delivery",
    "desc": "Truk engkel ganda 6 roda untuk muatan sampai 4.000 kg — distribusi dan pindahan besar.",
    "desc_en": "6-wheel double-engkel truck for loads up to 4,000 kg — distribution and big moves.",
    "meta": "Engkel ganda · maks. 4.000 kg",
    "maxDistanceKm": 500
  },
  {
    "id": "dfuso",
    "comingSoon": true,
    "name": "T-Delivere",
    "variant": "Fuso",
    "kind": "Delivery",
    "desc": "Truk Fuso untuk muatan berat sampai 8.000 kg — proyek, material, dan distribusi besar.",
    "desc_en": "Fuso truck for heavy loads up to 8,000 kg — projects, materials, and large distribution.",
    "meta": "Truk Fuso · maks. 8.000 kg",
    "maxDistanceKm": 500
  },
  {
    "id": "tmart",
    "comingSoon": true,
    "name": "T-Mart",
    "variant": "Belanja harian",
    "kind": "Belanja",
    "desc": "Belanja kebutuhan harian di Alfamart, Indomaret, atau pasar — driver belanja lalu antar. Harga barang dibayar terpisah saat barang diterima.",
    "desc_en": "Daily shopping at Alfamart, Indomaret, or the market — the driver shops and delivers. Goods are paid separately on delivery.",
    "meta": "Toko ditunjuk pelanggan",
    "shopping": true,
    "maxDistanceKm": 100
  },
  {
    "id": "tshop",
    "comingSoon": true,
    "name": "T-Shop",
    "variant": "Personal shopper",
    "kind": "Belanja",
    "desc": "Driver belikan barang apa pun dari toko mana pun yang kamu tunjuk. Ongkir sudah termasuk biaya belanja Rp5.000; harga barang dibayar terpisah saat barang diterima.",
    "desc_en": "Driver buys anything from any store you choose. The fare already includes the Rp5,000 shopping fee; goods are paid separately on delivery.",
    "meta": "Toko apa pun · biaya belanja Rp5.000",
    "shopping": true,
    "maxDistanceKm": 100
  },
  {
    "id": "tfood",
    "comingSoon": true,
    "name": "T-Food",
    "variant": "Pemesanan makanan",
    "kind": "Makanan",
    "desc": "Pesan makanan dari warung, resto, dan kafe di Karesidenan Madiun — diantar hangat ke alamatmu.",
    "desc_en": "Order food from stalls, restaurants, and cafés in Karesidenan Madiun — delivered warm to your door.",
    "meta": "Pesan makanan",
    "maxDistanceKm": 100
  }
];

export function findServicePublic(id) {
  return SERVICES_PUBLIC.find((s) => s.id === id) || null;
}

// Biaya jasa aplikasi Rp2.000 flat per order, semua layanan
// (DIPUTUSKAN Andrea 11 Des 2026). Nilai ini memang tampil ke
// pelanggan sebagai baris biaya jasa, jadi aman di katalog publik.
// total bayar = tarif perjalanan - diskon voucher + APP_FEE
// (+ total makanan untuk T-Food). Server order menghitung sendiri;
// angka klien tidak pernah dipercaya.
export const APP_FEE = 2000;

export function rupiah(n) {
  return "Rp" + new Intl.NumberFormat("id-ID").format(n);
}

export const DASHBOARD_URL = "https://ordertinulung.bakulanku.web.id";

// Layanan yang wajib foto bukti (aturan Andrea 11 Des 2026, migrasi
// 018): T-Delivere, T-Shop, T-Mart, T-Food.
export const PHOTO_REQUIRED_SERVICE_TYPES = ["T-Delivere", "T-Shop", "T-Mart", "T-Food"];
export function orderNeedsPhotos(serviceType) {
  return PHOTO_REQUIRED_SERVICE_TYPES.includes(String(serviceType || ""));
}

// Layanan antar penumpang (bukan barang): T-Bike & T-Car, semua varian.
export const PASSENGER_SERVICE_TYPES = ["T-Bike", "T-Car"];
export function orderIsPassenger(serviceType) {
  return PASSENGER_SERVICE_TYPES.includes(String(serviceType || ""));
}

export const REGIONS = [
  { code: "Md", name: "Kota Madiun", desc: "Pusat layanan · cakupan penuh" },
  { code: "Md", name: "Kab. Madiun", desc: "Mejayan, Dolopo, Geger & sekitarnya" },
  { code: "Mg", name: "Magetan", desc: "Magetan kota, Maospati, Sarangan" },
  { code: "Ng", name: "Ngawi", desc: "Ngawi kota, Paron, Mantingan" },
  { code: "Po", name: "Ponorogo", desc: "Ponorogo kota, Jenangan, Babadan" },
  { code: "Pc", name: "Pacitan", desc: "Pacitan kota & jalur selatan" },
];
