// Kamus halaman T-Food Paket C (Promo, Riwayat, Koleksi) — kunci
// datar ber-prefix "tfoodpages." (id + en). Koordinator menggabungkan
// kamus ini ke app/lib/i18n/index.js; sampai itu terjadi komponen
// TFoodPages membaca kamus ini langsung sebagai fallback supaya teks
// tidak pernah tampil sebagai kunci mentah.
// JANGAN terjemahkan nama merek: Tinulung, T-Food, T-Bike, T-Car,
// T-Delivere, T-Mart, T-Shop.
export const tfoodPagesDict = {
  id: {
    "tfoodpages.back": "Kembali ke T-Food",
    "tfoodpages.loading": "Memuat…",
    "tfoodpages.retry": "Coba lagi",
    "tfoodpages.explore": "Eksplor T-Food",

    // --- Promo ---
    "tfoodpages.promo.title": "Promo T-Food",
    "tfoodpages.promo.bannerTitle": "Promo buat kamu",
    "tfoodpages.promo.bannerSub": "Voucher Tinulung dan promo warung yang sedang berjalan, apa adanya.",
    "tfoodpages.promo.voucherSection": "Voucher Tinulung",
    "tfoodpages.promo.merchantSection": "Promo warung",
    "tfoodpages.promo.use": "Pakai",
    "tfoodpages.promo.terms": "Syarat & ketentuan",
    "tfoodpages.promo.minOrder": "Min. order {amount}",
    "tfoodpages.promo.notForFood": "Belum berlaku untuk T-Food",
    "tfoodpages.promo.forFood": "Berlaku untuk T-Food",
    "tfoodpages.promo.merchantDiscount": "Diskon {percent}%",
    "tfoodpages.promo.merchantMinSpend": "Min. belanja {amount}",
    "tfoodpages.promo.merchantMaxDiscount": "Maks. potongan {amount}",
    "tfoodpages.promo.viewMerchant": "Lihat warung",
    "tfoodpages.promo.merchantEmptyTitle": "Belum ada promo warung",
    "tfoodpages.promo.merchantEmptySub": "Warung yang sedang buka belum menjalankan promo. Cek lagi nanti, ya.",
    "tfoodpages.promo.merchantError": "Promo warung gagal dimuat. Periksa koneksimu lalu coba lagi.",

    // --- Riwayat ---
    "tfoodpages.history.title": "Riwayat T-Food",
    "tfoodpages.history.reorder": "Beli lagi",
    "tfoodpages.history.total": "Total",
    "tfoodpages.history.moreItems": "+{n} menu lain",
    "tfoodpages.history.loadMore": "Muat lagi",
    "tfoodpages.history.loadingMore": "Memuat…",
    "tfoodpages.history.emptyTitle": "Belum ada pesanan T-Food",
    "tfoodpages.history.emptySub": "Pesanan makananmu akan muncul di sini setelah kamu memesan.",
    "tfoodpages.history.noneYetTitle": "Belum ada pesanan T-Food di daftar ini",
    "tfoodpages.history.noneYetSub": "Muat lagi untuk melihat pesanan yang lebih lama.",
    "tfoodpages.history.error": "Riwayat gagal dimuat. Periksa koneksimu lalu coba lagi.",
    "tfoodpages.history.merchantFallback": "Warung T-Food",

    // --- Koleksi ---
    "tfoodpages.collection.title": "Koleksi",
    "tfoodpages.collection.emptyTitle": "Koleksimu masih kosong",
    "tfoodpages.collection.emptySub": "Warung favorit yang kamu simpan akan muncul di sini. Fitur simpan favorit belum tersedia — sementara ini, jelajahi warung yang sedang buka di T-Food.",
  },
  en: {
    "tfoodpages.back": "Back to T-Food",
    "tfoodpages.loading": "Loading…",
    "tfoodpages.retry": "Try again",
    "tfoodpages.explore": "Explore T-Food",

    // --- Promo ---
    "tfoodpages.promo.title": "T-Food Promos",
    "tfoodpages.promo.bannerTitle": "Promos for you",
    "tfoodpages.promo.bannerSub": "Current Tinulung vouchers and eatery promos, just as they are.",
    "tfoodpages.promo.voucherSection": "Tinulung vouchers",
    "tfoodpages.promo.merchantSection": "Eatery promos",
    "tfoodpages.promo.use": "Use",
    "tfoodpages.promo.terms": "Terms & conditions",
    "tfoodpages.promo.minOrder": "Min. order {amount}",
    "tfoodpages.promo.notForFood": "Not valid for T-Food yet",
    "tfoodpages.promo.forFood": "Valid for T-Food",
    "tfoodpages.promo.merchantDiscount": "{percent}% off",
    "tfoodpages.promo.merchantMinSpend": "Min. spend {amount}",
    "tfoodpages.promo.merchantMaxDiscount": "Max. discount {amount}",
    "tfoodpages.promo.viewMerchant": "View eatery",
    "tfoodpages.promo.merchantEmptyTitle": "No eatery promos yet",
    "tfoodpages.promo.merchantEmptySub": "Eateries that are open aren't running any promos right now. Check back later.",
    "tfoodpages.promo.merchantError": "Eatery promos failed to load. Check your connection and try again.",

    // --- History ---
    "tfoodpages.history.title": "T-Food History",
    "tfoodpages.history.reorder": "Order again",
    "tfoodpages.history.total": "Total",
    "tfoodpages.history.moreItems": "+{n} more items",
    "tfoodpages.history.loadMore": "Load more",
    "tfoodpages.history.loadingMore": "Loading…",
    "tfoodpages.history.emptyTitle": "No T-Food orders yet",
    "tfoodpages.history.emptySub": "Your food orders will show up here once you place one.",
    "tfoodpages.history.noneYetTitle": "No T-Food orders in this list yet",
    "tfoodpages.history.noneYetSub": "Load more to see older orders.",
    "tfoodpages.history.error": "History failed to load. Check your connection and try again.",
    "tfoodpages.history.merchantFallback": "T-Food eatery",

    // --- Collection ---
    "tfoodpages.collection.title": "Collection",
    "tfoodpages.collection.emptyTitle": "Your collection is empty",
    "tfoodpages.collection.emptySub": "Eateries you save as favorites will show up here. Saving favorites isn't available yet — for now, explore eateries that are open on T-Food.",
  },
};
