"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { apiFetch } from "../../lib/tinulung-api";

// Admin — daftar laporan pelanggan (11 Des 2026). Laporan dari form
// /tanya-jawab/laporan; admin membaca isi + mengubah status
// (Baru -> Diproses -> Selesai). Rute API:
//   GET  /admin/customer-reports?status=OPEN|IN_PROGRESS|RESOLVED
//   PATCH /admin/customer-reports { id, status }
// CATATAN: label halaman ini ditulis langsung (Bahasa Indonesia),
// bukan lewat kunci adm.* — app/lib/i18n/admin.js sedang dikerjakan
// room Admin, jadi kunci baru tidak ditambahkan supaya tidak bentrok;
// kunci bisa dipindah ke adm.* nanti.
// Halaman ini terpisah dari /admin/reports (rekap order + pendapatan
// milik room Admin) — tidak menyentuh file itu.
const STATUS_FILTERS = [
  { id: "all", label: "Semua" },
  { id: "OPEN", label: "Baru" },
  { id: "IN_PROGRESS", label: "Diproses" },
  { id: "RESOLVED", label: "Selesai" },
];

const STATUS_LABEL = { OPEN: "Baru", IN_PROGRESS: "Diproses", RESOLVED: "Selesai" };
const CATEGORY_LABEL = { DRIVER: "Driver", PAYMENT: "Pembayaran", APP: "Aplikasi", OTHER: "Lainnya" };

export default function AdminCustomerReports() {
  return (
    <AdminShell>
      {(pin) => <ReportsBody pin={pin} />}
    </AdminShell>
  );
}

function ReportsBody({ pin }) {
  const [filter, setFilter] = useState("all");
  const [reports, setReports] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setMsg("");
    const q = filter === "all" ? "" : `?status=${encodeURIComponent(filter)}`;
    const r = await apiFetch(`/admin/customer-reports${q}`, { pin });
    setLoading(false);
    if (r.ok) {
      setReports(Array.isArray(r.data?.reports) ? r.data.reports : []);
    } else {
      setReports(null);
      setMsg(r.error === "unavailable" ? "Layanan sedang bermasalah." : String(r.error || "Gagal memuat laporan."));
    }
  }, [pin, filter]);

  useEffect(() => {
    load();
  }, [load]);

  async function changeStatus(report, nextStatus) {
    if (report.status === nextStatus) return;
    setBusyId(report.id);
    setMsg("");
    const r = await apiFetch("/admin/customer-reports", {
      method: "PATCH",
      pin,
      body: { id: report.id, status: nextStatus },
    });
    setBusyId(null);
    if (r.ok && r.data?.report) {
      setReports((list) => (list || []).map((x) => (x.id === report.id ? r.data.report : x)));
    } else {
      setMsg(r.error === "unavailable" ? "Layanan sedang bermasalah." : String(r.error || "Gagal mengubah status."));
    }
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>Laporan Pelanggan</h1>
      </div>
      <p className="lead">Laporan dari halaman Bantuan &amp; Laporan. Ubah status setelah ditindaklanjuti.</p>
      {msg && <p className="sheet-hint">{msg}</p>}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={"chip" + (filter === f.id ? " active" : "")}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {loading ? (
        <p className="lead">Memuat…</p>
      ) : !reports || reports.length === 0 ? (
        <p className="lead">Belum ada laporan.</p>
      ) : (
        <div className="adm-table-wrap">
        <table className="table" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Pelapor</th>
              <th>Kategori</th>
              <th>Laporan</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((rep) => (
              <tr key={rep.id}>
                <td>{rep.created_at ? new Date(rep.created_at).toLocaleString("id-ID") : "—"}</td>
                <td>
                  {rep.reporter_name || "—"}
                  {rep.reporter_email ? <br /> : null}
                  {rep.reporter_email ? <small>{rep.reporter_email}</small> : null}
                </td>
                <td>{CATEGORY_LABEL[rep.category] || rep.category}</td>
                <td>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{rep.message}</p>
                  {rep.order_id ? <small>Order: {rep.order_id}</small> : null}
                  {rep.admin_note ? (
                    <p style={{ margin: "0.35rem 0 0" }}>
                      <small>Catatan admin: {rep.admin_note}</small>
                    </p>
                  ) : null}
                </td>
                <td>
                  <select
                    value={rep.status}
                    disabled={busyId === rep.id}
                    onChange={(e) => changeStatus(rep, e.target.value)}
                    aria-label="Ubah status laporan"
                  >
                    {Object.entries(STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
