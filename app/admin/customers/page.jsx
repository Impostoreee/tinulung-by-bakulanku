"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — daftar pelanggan (Andrea 11 Des 2026).
// Per pelanggan: nama, HP tersensor, email, saldo dompet, jumlah
// order, total belanja (order COMPLETED), tanggal daftar, order
// terakhir. Pencarian cocok sebagian pada nama/HP/email.
// API: GET /admin/customers?search=&page=&limit=
export default function AdminCustomers() {
  return (
    <AdminShell>
      {(pin) => <CustomersBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

function CustomersBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [customers, setCustomers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [search, setSearch] = useState("");
  const [queryText, setQueryText] = useState("");

  // Muat daftar; indikator loading penuh HANYA saat muat pertama
  // kali — saat mengetik/mencari, daftar lama tetap tampil supaya
  // tidak berkedip (Temuan 6, 11 Des 2026).
  const load = useCallback(
    async (q, initial = false) => {
      if (initial) setLoading(true);
      const r = await apiFetch(
        `/admin/customers?search=${encodeURIComponent(q || "")}`,
        { pin },
      );
      if (initial) setLoading(false);
      if (r.ok) {
        setCustomers(Array.isArray(r.data?.customers) ? r.data.customers : []);
        setTotal(Number(r.data?.pagination?.total) || 0);
        setApiDown(false);
      } else setApiDown(true);
    },
    [pin],
  );

  useEffect(() => {
    load("", true);
  }, [load]);

  // Pencarian jalan setelah pengguna berhenti mengetik 400 ms.
  useEffect(() => {
    const h = setTimeout(() => {
      if (queryText !== search) {
        setSearch(queryText);
        load(queryText.trim());
      }
    }, 400);
    return () => clearTimeout(h);
  }, [queryText, search, load]);

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.cus.title")}</h1>
      </div>
      <p className="lead">
        {t("adm.cus.lead")} {total > 0 ? `(${total})` : ""}
      </p>
      {apiDown && <p className="sheet-hint">{t("adm.cus.apiDown")}</p>}
      <div className="field" style={{ maxWidth: 360 }}>
        <label>{t("adm.cus.searchLabel")}</label>
        <input
          type="search"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder={t("adm.cus.searchPh")}
        />
      </div>
      <div style={{ marginBottom: "1rem" }}>
        <a
          className="btn"
          href={`/api/tinulung/admin/customers/export?search=${encodeURIComponent(search)}`}
          download
        >
          {t("adm.cus.downloadCsv")}
        </a>
      </div>
      {loading ? (
        <p className="lead">{t("adm.ov.loading")}</p>
      ) : customers.length === 0 ? (
        <p className="lead">
          {search ? t("adm.cus.noMatch") : t("adm.cus.empty")}
        </p>
      ) : (
        customers.map((c) => (
          <div className="card" key={c.id} style={{ marginBottom: "1rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.5rem",
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong>{c.name || c.email || t("adm.common.noName")}</strong>
                <div className="sheet-hint">
                  {c.phone || t("adm.cus.noPhone")}
                  {c.email ? ` · ${c.email}` : ""}
                </div>
                <div className="sheet-hint">
                  {t("adm.cus.joined")}: {formatDateTime(c.created_at, lang)}
                  {c.last_order_at
                    ? ` · ${t("adm.cus.lastOrder")}: ${formatDateTime(c.last_order_at, lang)}`
                    : ` · ${t("adm.cus.neverOrdered")}`}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <small>{t("adm.cus.wallet")}</small>
                <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                  {rupiah(c.wallet_balance)}
                </div>
              </div>
            </div>
            <div className="sheet-hint">
              {t("adm.cus.orders")}: {c.orders_count} ·{" "}
              {t("adm.cus.totalSpent")}: {rupiah(c.total_spent)}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
