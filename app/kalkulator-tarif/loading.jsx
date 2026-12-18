// Skeleton seketika saat rute dimuat: halaman ini server-render
// menunggu tarif contoh dari DB, tanpa loading.jsx klik terasa
// tidak merespons lalu berpindah terlambat (temuan uji login
// Andrea 18 Des 2026).
import PageSkeleton from "../components/PageSkeleton";

export default function Loading() {
  return <PageSkeleton variant="list" />;
}
