"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useLanguage } from "../../components/LanguageProvider";
import { t } from "../../lib/i18n/index";
import { apiFetch, customerHeaders } from "../../lib/tinulung-api";
import { getSession } from "../../lib/dashboard";
import ServiceIcon from "../../components/ServiceIcon";

// Form laporan pelanggan (11 Des 2026) — menggantikan keadaan kosong.
// Kategori + order terkait (opsional, dari riwayat) + pesan -> POST
// /api/tinulung/customer-reports (migrasi 028). Di bawah form tampil
// daftar laporan sendiri beserta status penanganannya (GET route yang
// sama). Tamu (belum masuk) hanya melihat ajakan masuk + kontak CS —
// laporan butuh akun supaya bisa ditindaklanjuti.
const CATEGORIES = ["DRIVER", "PAYMENT", "APP", "OTHER"];
const STATUS_KEY = { OPEN: "help.reports.statusOpen", IN_PROGRESS: "help.reports.statusProgress", RESOLVED: "help.reports.statusResolved" };

export default function LaporanPage() {
  const { lang } = useLanguage();
  const [authed, setAuthed] = useState(null); // null = belum dicek
  const [orders, setOrders] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("DRIVER");
  const [orderId, setOrderId] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    (async () => {
      const s = getSession();
      setAuthed(!!s);
      if (!s) {
        setLoading(false);
        return;
      }
      const headers = customerHeaders(s);
      const [h, r] = await Promise.all([
        apiFetch("/rides/history", { headers }),
        apiFetch("/customer-reports", { headers }),
      ]);
      if (h.ok && Array.isArray(h.data?.orders)) setOrders(h.data.orders.slice(0, 20));
      if (r.ok && Array.isArray(r.data?.reports)) setReports(r.data.reports);
      setLoading(false);
    })();
  }, []);

  async function submit(e) {
    e.preventDefault();
    const s = getSession();
    if (!s || sending) return;
    const text = message.trim();
    if (text.length < 10) return;
    setSending(true);
    setNotice("");
    const r = await apiFetch("/customer-reports", {
      method: "POST",
      headers: customerHeaders(s),
      body: { category, order_id: orderId || null, message: text },
    });
    setSending(false);
    if (r.ok && r.data?.report) {
      setReports((list) => [r.data.report, ...list]);
      setMessage("");
      setOrderId("");
      setNotice(t(lang, "help.reports.success"));
    } else {
      setNotice(t(lang, "help.reports.failed"));
    }
  }

  const catKey = (c) => `help.reports.cat${c === "DRIVER" ? "Driver" : c === "PAYMENT" ? "Payment" : c === "APP" ? "App" : "Other"}`;

  return (
    <div className="hl-page">
      <div className="hl-head">
        <Link href="/tanya-jawab" className="hl-back" aria-label={t(lang, "help.reports.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="hl-title">{t(lang, "help.myReports")}</h1>
      </div>

      {loading ? (
        <p className="hl-empty">{t(lang, "help.reports.loading")}</p>
      ) : authed === false ? (
        <div className="hl-report-empty">
          <p className="hl-empty-title">{t(lang, "help.reports.needLogin")}</p>
          <Link href="/masuk" className="ui-cta">
            <span className="ui-cta-main">
              <span className="ui-cta-label">{t(lang, "help.reports.needLoginBtn")}</span>
            </span>
            <span className="ui-cta-arrow" aria-hidden="true">
              <ServiceIcon name="chevron" size={20} />
            </span>
          </Link>
          <p className="hl-empty-sub">{t(lang, "help.contactUs")}</p>
        </div>
      ) : (
        <>
          <form onSubmit={submit} className="ui-card hl-report-form up-form">
            <h2 className="ui-section-title">{t(lang, "help.reports.formTitle")}</h2>
            <div className="field">
              <label htmlFor="rep-category">{t(lang, "help.reports.categoryLabel")}</label>
              <select className="ui-field" id="rep-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(lang, catKey(c))}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="rep-order">{t(lang, "help.reports.orderLabel")}</label>
              <select className="ui-field" id="rep-order" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                <option value="">{t(lang, "help.reports.orderNone")}</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.service || "Tinulung"} · {o.created_at ? new Date(o.created_at).toLocaleDateString("id-ID") : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="rep-message">{t(lang, "help.reports.messageLabel")}</label>
              <textarea
                className="ui-field ui-field--area"
                id="rep-message"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t(lang, "help.reports.messagePlaceholder")}
                minLength={10}
                maxLength={2000}
                required
              />
            </div>
            {notice && (
              <p className="up-notice" role="status">
                {notice}
              </p>
            )}
            <button type="submit" className="ui-cta" disabled={sending || message.trim().length < 10}>
              <span className="ui-cta-main">
                <span className="ui-cta-label">
                  {sending ? t(lang, "help.reports.sending") : t(lang, "help.reports.submit")}
                </span>
              </span>
              <span className="ui-cta-arrow" aria-hidden="true">
                <ServiceIcon name="chevron" size={20} />
              </span>
            </button>
          </form>

          <h2 className="ui-section-title up-title-spaced">{t(lang, "help.reports.listTitle")}</h2>
          {reports.length === 0 ? (
            <div className="hl-report-empty">
              <p className="hl-empty-title">{t(lang, "help.reports.emptyTitle")}</p>
              <p className="hl-empty-sub">{t(lang, "help.reports.emptySub")}</p>
            </div>
          ) : (
            <ul className="up-report-list">
              {reports.map((rep) => (
                <li key={rep.id} className="ui-card up-report-item">
                  <div className="up-report-head">
                    <strong>{t(lang, catKey(rep.category))}</strong>
                    <span className="ui-chip up-status up-status--ok">{t(lang, STATUS_KEY[rep.status] || "help.reports.statusOpen")}</span>
                  </div>
                  <p className="hl-report-msg">{rep.message}</p>
                  {rep.admin_note ? (
                    <p className="hl-report-note">
                      {t(lang, "help.reports.adminNote")}: {rep.admin_note}
                    </p>
                  ) : null}
                  <p className="hl-report-date">
                    {rep.created_at ? new Date(rep.created_at).toLocaleString("id-ID") : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
