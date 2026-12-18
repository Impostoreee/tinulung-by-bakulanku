// Skeleton muat rute pelanggan (performa 12 Des 2026): tampil
// seketika saat navigasi (loading.jsx per segmen) dengan dimensi
// mirip layar aslinya supaya tidak ada lompatan tata letak saat
// isi asli datang. Tanpa teks/data contoh — hanya blok abu.
// Rebuild monokrom (Andrea 18 Des 2026): latar putih/hitam dan
// blok abu token .rb-customer; header gradasi biru lama dihapus
// supaya transisi masuk -> Beranda tidak berkilasan biru lalu
// putih. Token --bg/--chip/--surface-muted didefinisikan
// app/rebuild.css ter-scope .rb-customer (wrapper AppShell).
const block = (style) => ({
  background: "var(--chip, #f2f2f2)",
  borderRadius: 16,
  ...style,
});

export default function PageSkeleton({ variant = "list" }) {
  if (variant === "map") {
    // Layar peta + sheet bawah (T-Bike/T-Delivere/Pesan Cepat):
    // kartu alamat 62px di atas, sheet menempel di bawah.
    return (
      <div aria-busy="true" style={{ minHeight: "100dvh", position: "relative", background: "var(--surface-muted, #f7f7f7)" }}>
        <div style={block({ height: 62, margin: "12px 12px 0", borderRadius: 22, background: "var(--card, #fff)" })} />
        <div style={block({ position: "absolute", left: 0, right: 0, bottom: 0, height: "42dvh", borderRadius: "24px 24px 0 0", background: "var(--card, #fff)", padding: 16 })}>
          <div style={block({ height: 20, width: "55%", marginBottom: 14 })} />
          <div style={block({ height: 52, marginBottom: 10 })} />
          <div style={block({ height: 52, marginBottom: 10 })} />
          <div style={block({ height: 52 })} />
        </div>
      </div>
    );
  }
  if (variant === "home") {
    // Beranda rebuild: sapaan + pencarian pill + baris saldo +
    // grid layanan, di atas latar polos (tanpa header berwarna).
    return (
      <div aria-busy="true" style={{ maxWidth: 560, margin: "0 auto", padding: "16px 16px 0", background: "var(--bg, #ffffff)", minHeight: "100dvh" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={block({ width: 48, height: 48, borderRadius: 999, flex: "none" })} />
          <div style={{ flex: 1 }}>
            <div style={block({ height: 18, width: "62%", marginBottom: 8 })} />
            <div style={block({ height: 14, width: "38%" })} />
          </div>
          <div style={block({ width: 44, height: 44, borderRadius: 999, flex: "none" })} />
        </div>
        <div style={block({ height: 54, borderRadius: 999, marginTop: 16 })} />
        <div style={block({ height: 24, width: "55%", marginTop: 20 })} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, marginTop: 20 }}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} style={block({ height: 72 })} />
          ))}
        </div>
        <div style={block({ height: 52, marginTop: 20 })} />
      </div>
    );
  }
  // Daftar (T-Food/Aktivitas): kepala + baris kartu.
  return (
    <div aria-busy="true" style={{ padding: 16, background: "var(--bg, #ffffff)", minHeight: "100dvh" }}>
      <div style={block({ height: 28, width: "45%", marginBottom: 16 })} />
      <div style={block({ height: 52, borderRadius: 999, marginBottom: 16 })} />
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} style={block({ height: 92, marginBottom: 12 })} />
      ))}
    </div>
  );
}
