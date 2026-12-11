"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import ServiceIcon from "../../components/ServiceIcon";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, customerHeaders, formatDateTime } from "../../lib/tinulung-api";

// Inbox Chat pelanggan (ITEM 2, 11 Des 2026): daftar percakapan chat
// per order dari GET /api/tinulung/orders/chat-list — terbaru dulu,
// nama driver / layanan, cuplikan pesan terakhir, lencana belum dibaca
// (pesan driver yang is_read = false). Ketuk satu percakapan membuka
// detail order itu di Aktivitas (?order=<id> — Aktivitas membuka
// detailnya dan menggulir ke chat), tempat OrderChat berada; tidak ada
// halaman chat baru. Tanda sudah dibaca: GET chat order itu
// (/api/tinulung/orders/[id]/chat, dipakai OrderChat saat dibuka)
// menandai pesan dari driver sebagai is_read = true, jadi lencana di
// sini berkurang saat pelanggan kembali. Bila belum ada percakapan,
// tampilkan keadaan kosong yang jujur — tanpa percakapan palsu.

const SERVICE_ICON = {
  "T-Bike": "motor",
  "T-Car": "car",
  "T-Delivere": "box",
  "T-Mart": "home",
  "T-Shop": "tag",
  "T-Food": "food",
};

export default function DashboardChat() {
  const { lang, t } = useLanguage();
  const [conversations, setConversations] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await apiFetch("/orders/chat-list", { headers: customerHeaders() });
      if (cancelled) return;
      if (r.ok) {
        setConversations(Array.isArray(r.data?.conversations) ? r.data.conversations : []);
        setFailed(false);
      } else {
        setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  function snippet(c) {
    const text = String(c.last_message || "").trim();
    if (text) return text;
    if (c.last_attachment_type === "image") return t("dash.chatInbox.photo");
    if (c.last_attachment_type === "file") return t("dash.chatInbox.file");
    return "";
  }

  return (
    <div className="act-page">
      <div className="act-head">
        <Link href="/beranda" className="act-back" aria-label={t("dash.chat.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="act-title">{t("dash.chat.title")}</h1>
      </div>

      {conversations === null && !failed && <p>{t("dash.chatInbox.loading")}</p>}

      {failed && (
        <>
          <p className="act-empty">{t("dash.chatInbox.error")}</p>
          <Link className="btn" href="/dashboard/aktivitas">{t("dash.chat.viewActivity")}</Link>
        </>
      )}

      {conversations !== null && !failed && conversations.length === 0 && (
        <>
          <p className="act-empty">{t("dash.chatInbox.empty")}</p>
          <p className="act-empty">{t("dash.chatInbox.emptyHint")}</p>
          <Link className="btn" href="/dashboard/aktivitas">{t("dash.chat.viewActivity")}</Link>
        </>
      )}

      {conversations !== null && !failed && conversations.length > 0 && conversations.map((c) => {
        const unread = Number(c.unread_count) || 0;
        const title = c.driver_name || c.service_type || "";
        const service = [c.service_type, c.variant].filter(Boolean).join(" · ");
        return (
          <Link
            key={c.order_id}
            className="card act-card chat-inbox-item"
            href={`/dashboard/aktivitas?order=${encodeURIComponent(c.order_id)}`}
            aria-label={`${title} — ${t("dash.chatInbox.openChat")}`}
          >
            <div className="act-card-main">
              <span className="act-card-icon" aria-hidden="true">
                <ServiceIcon name={SERVICE_ICON[c.service_type] || "pin"} size={28} />
              </span>
              <div className="act-card-body">
                <p className="act-card-dest">{title}</p>
                {service && <p className="act-card-route">{service}</p>}
                <p className="act-card-route">{snippet(c)}</p>
              </div>
              <div className="act-card-side">
                <span className="act-card-date">{formatDateTime(c.last_message_at, lang)}</span>
                {unread > 0 && (
                  <span
                    className="chat-inbox-unread"
                    aria-label={t("dash.chatInbox.unread").replace("{n}", String(unread))}
                  >
                    {unread}
                  </span>
                )}
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
