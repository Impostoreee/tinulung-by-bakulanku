/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    // HTML halaman customer tidak boleh disajikan dari cache HTTP
    // Safari sesudah deploy (Andrea 12 Des 2026 15:31 WIB melihat
    // bundle lama: "tampilanya gaada perubahan"). Aset _next/static
    // tetap hashed + immutable dari Vercel; yang direvalidasi hanya
    // dokumen HTML-nya supaya chunk baru selalu termuat.
    const noCacheHtml = [
      { key: "Cache-Control", value: "no-cache, must-revalidate" },
    ];
    return [
      { source: "/t-bike", headers: noCacheHtml },
      { source: "/beranda", headers: noCacheHtml },
      { source: "/sw.js", headers: noCacheHtml },
    ];
  },
};
export default nextConfig;
