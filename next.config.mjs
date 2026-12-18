/** @type {import('next').NextConfig} */
const nextConfig = {
  // Optimasi gambar (performa 12 Des 2026): AVIF/WebP + ukuran
  // perangkat HP saja (website khusus mobile) supaya next/image
  // tidak membuat varian desktop besar yang tidak pernah dipakai.
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [320, 390, 430, 640, 750, 828],
    imageSizes: [16, 32, 48, 64, 96, 128, 200, 256, 384],
  },
  async headers() {
    // HTML halaman customer tidak boleh disajikan dari cache HTTP
    // Safari sesudah deploy (Andrea 12 Des 2026 15:31 WIB melihat
    // bundle lama: "tampilanya gaada perubahan"). Aset _next/static
    // tetap hashed + immutable dari Vercel; yang direvalidasi hanya
    // dokumen HTML-nya supaya chunk baru selalu termuat.
    const noCacheHtml = [
      { key: "Cache-Control", value: "no-cache, must-revalidate" },
    ];
    // Aset public (logo/ikon/font, performa 12 Des 2026): cache
    // 1 hari + stale-while-revalidate seminggu. Nama berkas tidak
    // ber-hash, jadi TIDAK immutable — logo yang diganti tetap
    // menyusul lewat revalidasi latar. HTML tidak ikut aturan ini.
    const publicAsset = [
      {
        key: "Cache-Control",
        value: "public, max-age=86400, stale-while-revalidate=604800",
      },
    ];
    return [
      { source: "/t-bike", headers: noCacheHtml },
      { source: "/beranda", headers: noCacheHtml },
      // HTML rute driver anti-cache Safari (temuan audit 7): di host
      // driver rute tampil tanpa prefix (/dashboard /dokumen /masuk
      // /daftar hasil rewrite middleware), di host utama bentuknya
      // /driver/*. Tanpa ini Safari bisa menyajikan bundle dashboard
      // lama sesudah deploy (bug ONLINE/sheet yang sudah diperbaiki
      // terlihat belum berubah di HP driver).
      { source: "/dashboard", headers: noCacheHtml },
      { source: "/dokumen", headers: noCacheHtml },
      { source: "/masuk", headers: noCacheHtml },
      { source: "/daftar", headers: noCacheHtml },
      { source: "/driver", headers: noCacheHtml },
      { source: "/driver/:path*", headers: noCacheHtml },
      { source: "/sw.js", headers: noCacheHtml },
      // Manifest PWA per portal (18 Des 2026): wajib direvalidasi
      // supaya browser mengambil manifest baru (customer monokrom
      // /beranda), bukan salinan lama biru start /driver/dashboard.
      { source: "/manifest.webmanifest", headers: noCacheHtml },
      { source: "/manifest-driver.webmanifest", headers: noCacheHtml },
      { source: "/manifest-merchant.webmanifest", headers: noCacheHtml },
      { source: "/manifest-admin.webmanifest", headers: noCacheHtml },
      { source: "/:file(.*\\.(?:png|jpg|jpeg|webp|avif|svg|ico))", headers: publicAsset },
      { source: "/fonts/:file(.*)", headers: publicAsset },
    ];
  },
};
export default nextConfig;
