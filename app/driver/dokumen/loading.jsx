// Layar muat Dokumen (video putaran 5, 12 Des 2026): tanpa ini
// navigasi ke /dokumen menampilkan halaman sebelumnya (peta
// Beranda) tembus sesaat sampai halaman Dokumen dirender.
// Skeleton opak penuh layar, bentuk sama daftar dokumen.
export default function DriverDokumenLoading() {
  return (
    <div className="drv2-page drv2-docs" aria-busy="true">
      <div className="drv2-docs-head">
        <span className="drv2-doc-skel-line" style={{ width: 120, height: 20 }} />
      </div>
      <div className="drv2-docs-list">
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="drv2-doc-row drv2-doc-skeleton" key={i} aria-hidden="true">
            <span className="drv2-doc-skel-line wide" />
            <span className="drv2-doc-skel-line" />
            <span className="drv2-doc-skel-thumb" />
          </div>
        ))}
      </div>
    </div>
  );
}
