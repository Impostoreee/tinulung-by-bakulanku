// Layar muat dashboard (Dokumen->Pesan, Andrea 19:24 WIB):
// skeleton opak penuh layar supaya halaman sebelumnya tidak
// tembus/tumpang tindih selagi dashboard dirender.
export default function DriverDashboardLoading() {
  return <div className="drv2-page" aria-busy="true" />;
}
