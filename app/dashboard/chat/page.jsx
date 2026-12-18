"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import ServiceIcon, { PastelServiceIcon } from "../../components/ServiceIcon";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, customerHeaders, formatDateTime, statusLabel } from "../../lib/tinulung-api";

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

// Paging inbox (ITEM 14, 11 Des 2026): 20 percakapan per halaman
// lewat ?page=&limit= di GET /orders/chat-list (respons menyertakan
// pagination { page, limit, total, total_pages }); habis saat
// page >= total_pages. Urutan server terbaru dulu + tiebreaker id,
// dan penggabungan di klien membuang order_id yang sudah ada —
// tidak ada duplikat antar halaman.
const PAGE_SIZE = 20;

function pageHasMore(data, list, page) {
  const p = data?.pagination;
  if (p && Number.isFinite(Number(p.total_pages))) return page < Number(p.total_pages);
  return list.length >= PAGE_SIZE;
}

// Ubin ikon pastel per layanan — ikon + tone sama dengan grid
// Beranda / baris Aktivitas. Layanan tidak dikenal: pin/gray.
const SERVICE_TILE = {
  "T-Bike": { name: "motor", tone: "blue" },
  "T-Car": { name: "car", tone: "sky" },
  "T-Delivere": { name: "box", tone: "violet" },
  "T-Food": { name: "food", tone: "peach" },
  "T-Mart": { name: "store", tone: "teal" },
  "T-Shop": { name: "bag", tone: "pink" },
};

// Label status order per layanan (satu sumber: status asli server
// di chat-list; cerminan Aktivitas) — layanan antar "kurir",
// selesai tidak pernah berbunyi driver masih berjalan.
const DELIVERY_SERVICES = ["T-Delivere", "T-Food", "T-Mart", "T-Shop"];
const DELIVERY_STATUS_LABEL = {
  SEARCHING: { id: "Mencari kurir", en: "Finding a courier" },
  ASSIGNED: { id: "Kurir ditemukan", en: "Courier found" },
  ARRIVED: { id: "Kurir sudah tiba", en: "Courier has arrived" },
  IN_TRIP: { id: "Dalam pengantaran", en: "On its way to you" },
  COMPLETED: { id: "Selesai", en: "Completed" },
};
function inboxStatusLabel(c, lang) {
  const status = String(c.status || "").toUpperCase();
  if (!status) return null;
  if (DELIVERY_SERVICES.includes(c.service_type) && DELIVERY_STATUS_LABEL[status]) {
    return DELIVERY_STATUS_LABEL[status][lang === "en" ? "en" : "id"];
  }
  return statusLabel(status, lang);
}
const ACTIVE_STATUSES = ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP", "SCHEDULED"];

export default function DashboardChat() {
  const { lang, t } = useLanguage();
  const [conversations, setConversations] = useState(null);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const pageRef = useRef(0);
  const loadingMoreRef = useRef(false);

  function applyPaging(page, more) {
    pageRef.current = page;
    setHasMore(more);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await apiFetch(`/orders/chat-list?page=1&limit=${PAGE_SIZE}`, {
        headers: customerHeaders(),
      });
      if (cancelled) return;
      if (r.ok) {
        const list = Array.isArray(r.data?.conversations) ? r.data.conversations : [];
        setConversations(list);
        applyPaging(1, pageHasMore(r.data, list, 1));
        setFailed(false);
      } else {
        setFailed(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadMore() {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(false);
    const next = pageRef.current + 1;
    const r = await apiFetch(`/orders/chat-list?page=${next}&limit=${PAGE_SIZE}`, {
      headers: customerHeaders(),
    });
    loadingMoreRef.current = false;
    setLoadingMore(false);
    if (!r.ok) {
      setLoadMoreError(true);
      return;
    }
    const list = Array.isArray(r.data?.conversations) ? r.data.conversations : [];
    applyPaging(next, pageHasMore(r.data, list, next));
    setConversations((prev) => {
      const seen = new Set((prev || []).map((c) => c.order_id));
      return [...(prev || []), ...list.filter((c) => !seen.has(c.order_id))];
    });
  }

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
        <h1 className="act-title ui-screen-title">{t("dash.chat.title")}</h1>
      </div>

      {conversations === null && !failed && (
        <div className="ui-card act-state"><p className="ui-meta">{t("dash.chatInbox.loading")}</p></div>
      )}

      {failed && (
        <div className="ui-card act-state">
          <p className="ui-meta">{t("dash.chatInbox.error")}</p>
          <Link className="btn" href="/dashboard/aktivitas">{t("dash.chat.viewActivity")}</Link>
        </div>
      )}

      {conversations !== null && !failed && conversations.length === 0 && (
        <div className="ui-card act-state">
          <p className="ui-meta">{t("dash.chatInbox.empty")}</p>
          <p className="ui-meta">{t("dash.chatInbox.emptyHint")}</p>
          <Link className="btn" href="/dashboard/aktivitas">{t("dash.chat.viewActivity")}</Link>
        </div>
      )}

      {conversations !== null && !failed && conversations.length > 0 && (
      <div className="ui-card ui-card--flush act-list">
      {conversations.map((c) => {
        const unread = Number(c.unread_count) || 0;
        const title = c.driver_name || c.service_type || "";
        const service = [c.service_type, c.variant].filter(Boolean).join(" · ");
        const text = snippet(c);
        return (
          <Link
            key={c.order_id}
            className="ui-row act-inbox-row"
            href={`/dashboard/aktivitas?order=${encodeURIComponent(c.order_id)}`}
            aria-label={`${title} — ${t("dash.chatInbox.openChat")}`}
          >
            <PastelServiceIcon {...(SERVICE_TILE[c.service_type] || { name: "pin", tone: "gray" })} size={24} />
            <span className="ui-row-main">
              <span className="ui-row-title act-inbox-title">{title}</span>
              {service && <span className="ui-row-sub">{service}</span>}
              {text && (
                <span className={`ui-row-sub act-snippet${unread > 0 ? " act-snippet--unread" : ""}`}>{text}</span>
              )}
            </span>
            <span className="ui-row-right act-inbox-right">
              <span className="ui-row-meta act-inbox-time">{formatDateTime(c.last_message_at, lang)}</span>
              {inboxStatusLabel(c, lang) && (
                <span className={`ui-ribbon act-inbox-status${ACTIVE_STATUSES.includes(String(c.status || "").toUpperCase()) ? " act-inbox-status--active" : ""}`}>
                  {inboxStatusLabel(c, lang)}
                </span>
              )}
              {unread > 0 && (
                <span
                  className="ui-badge-count"
                  aria-label={t("dash.chatInbox.unread").replace("{n}", String(unread))}
                >
                  {unread}
                </span>
              )}
            </span>
          </Link>
        );
      })}
      </div>
      )}

      {conversations !== null && !failed && hasMore && (
        <div className="act-load-wrap">
          <button
            type="button"
            className="ui-chip ui-chip--on act-load-more"
            disabled={loadingMore}
            onClick={loadMore}
          >
            {loadingMore ? t("dash.common.loadingMore") : t("dash.common.loadMore")}
          </button>
          {loadMoreError && <p className="ui-meta">{t("dash.common.loadMoreFailed")}</p>}
        </div>
      )}
    </div>
  );
}
