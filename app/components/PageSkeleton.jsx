// Skeleton muat rute pelanggan (performa 12 Des 2026): tampil
// seketika saat navigasi (loading.jsx per segmen) dengan dimensi
// mirip layar aslinya supaya tidak ada lompatan tata letak saat
// isi asli datang. Tanpa teks/data contoh — hanya blok abu.
const block = (style) => ({
  background: "var(--surface-muted, #e8edf5)",
  borderRadius: 16,
  ...style,
});

export default function PageSkeleton({ variant = "list" }) {
  if (variant === "map") {
    // Layar peta + sheet bawah (T-Bike/T-Delivere/Pesan Cepat):
    // kartu alamat 62px di atas, sheet menempel di bawah.
    return (
      <div aria-busy="true" style={{ minHeight: "100dvh", position: "relative", background: "var(--surface-muted, #e8edf5)" }}>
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
    // Beranda: header gradasi + kartu saldo tumpang tindih + grid.
    return (
      <div aria-busy="true">
        <div style={{ height: 190, borderRadius: "0 0 28px 28px", background: "linear-gradient(135deg,#274BA7,#1B9BFF)", padding: "20px 16px" }}>
          <div style={block({ height: 24, width: "70%", background: "rgba(255,255,255,.35)", marginBottom: 18 })} />
          <div style={block({ height: 52, borderRadius: 999, background: "rgba(255,255,255,.9)" })} />
        </div>
        <div style={block({ height: 150, margin: "-34px 16px 0", background: "var(--card, #fff)", boxShadow: "0 8px 24px rgba(12,27,63,.08)" })} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, padding: 16 }}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} style={block({ height: 72 })} />
          ))}
        </div>
      </div>
    );
  }
  // Daftar (T-Food/Aktivitas): kepala + baris kartu.
  return (
    <div aria-busy="true" style={{ padding: 16 }}>
      <div style={block({ height: 28, width: "45%", marginBottom: 16 })} />
      <div style={block({ height: 52, borderRadius: 999, marginBottom: 16 })} />
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} style={block({ height: 92, marginBottom: 12 })} />
      ))}
    </div>
  );
}
