"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";

// Admin — moderasi ulasan warung T-Food (Batch F Fase 3).
// Sembunyikan/tampilkan ulasan pelanggan atau balasan warung yang
// melanggar; menyembunyikan wajib alasan. Tersembunyi tidak tampil
// ke publik/merchant dan tidak dihitung rata-rata bintang.
// Rute API: GET/PATCH /admin/merchant-reviews.
// Label lokal id/en di sini (pola label lokal AdminShell), bukan
// kunci baru di app/lib/i18n/admin.js.
const LABELS = {
  id: {
    title: "Ulasan Warung",
    lead: "Moderasi ulasan pelanggan dan balasan warung T-Food. Menyembunyikan wajib alasan; yang tersembunyi tidak tampil ke publik/merchant dan tidak dihitung rata-rata bintang.",
    all: "Semua",
    visible: "Tampil",
    hidden: "Tersembunyi",
    loading: "Memuat…",
    empty: "Belum ada ulasan warung.",
    customer: "Pelanggan",
    reply: "Balasan warung",
    noReply: "Belum dibalas warung.",
    reviewHidden: "Ulasan disembunyikan",
    replyHidden: "Balasan disembunyikan",
    reason: "Alasan",
    hideReview: "Sembunyikan ulasan",
    showReview: "Tampilkan ulasan",
    hideReply: "Sembunyikan balasan",
    showReply: "Tampilkan balasan",
    reasonPh: "Alasan menyembunyikan (wajib)…",
    confirmHide: "Ya, sembunyikan",
    cancel: "Batal",
    saved: "Moderasi tersimpan.",
    failed: "Gagal menyimpan moderasi.",
    loadFailed: "Gagal memuat ulasan warung.",
  },
  en: {
    title: "Eatery Reviews",
    lead: "Moderate T-Food customer reviews and eatery replies. Hiding requires a reason; hidden content isn't shown to the public or the eatery and doesn't count toward the star average.",
    all: "All",
    visible: "Visible",
    hidden: "Hidden",
    loading: "Loading…",
    empty: "No eatery reviews yet.",
    customer: "Customer",
    reply: "Eatery reply",
    noReply: "No eatery reply yet.",
    reviewHidden: "Review hidden",
    replyHidden: "Reply hidden",
    reason: "Reason",
    hideReview: "Hide review",
    showReview: "Show review",
    hideReply: "Hide reply",
    showReply: "Show reply",
    reasonPh: "Reason for hiding (required)…",
    confirmHide: "Yes, hide it",
    cancel: "Cancel",
    saved: "Moderation saved.",
    failed: "Couldn't save moderation.",
    loadFailed: "Couldn't load eatery reviews.",
  },
};

export default function AdminMerchantReviews() {
  return (
    <AdminShell>
      {(pin) => <ReviewsBody pin={pin} />}
    </AdminShell>
  );
}

function ReviewsBody({ pin }) {
  const { lang } = useLanguage();
  const L = LABELS[lang] || LABELS.id;
  const [filter, setFilter] = useState("all");
  const [reviews, setReviews] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  // Konfirmasi sembunyi: { id, target } + alasan yang diketik.
  const [confirm, setConfirm] = useState(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const r = await apiFetch(`/admin/merchant-reviews?filter=${filter}`, { pin });
    if (r.ok) setReviews(Array.isArray(r.data?.reviews) ? r.data.reviews : []);
    else {
      setReviews([]);
      setMsg(r.error === "unavailable" ? L.loadFailed : String(r.error || L.loadFailed));
    }
  }, [pin, filter, L.loadFailed]);
  useEffect(() => { load(); }, [load]);

  async function moderate(review, target, action, withReason) {
    setBusy(`${review.id}-${target}`);
    setMsg("");
    const r = await apiFetch("/admin/merchant-reviews", {
      method: "PATCH",
      pin,
      body: { id: review.id, target, action, reason: withReason || null },
    });
    setBusy("");
    if (r.ok && r.data?.review) {
      setReviews((list) =>
        (list || []).map((x) => (x.id === review.id ? r.data.review : x)),
      );
      setConfirm(null);
      setReason("");
      setMsg(L.saved);
    } else {
      setMsg(r.error === "unavailable" ? L.failed : String(r.error || L.failed));
    }
  }

  function actionButton(review, target, isHidden) {
    const key = `${review.id}-${target}`;
    if (isHidden) {
      return (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy === key}
          onClick={() => moderate(review, target, "show", null)}
          style={{ padding: "0.4rem 0.9rem" }}
        >
          {target === "review" ? L.showReview : L.showReply}
        </button>
      );
    }
    return (
      <button
        type="button"
        className="btn btn-ghost"
        disabled={busy === key}
        onClick={() => { setConfirm({ id: review.id, target }); setReason(""); }}
        style={{ padding: "0.4rem 0.9rem" }}
      >
        {target === "review" ? L.hideReview : L.hideReply}
      </button>
    );
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>{L.title}</h1>
      </div>
      <p className="lead">{L.lead}</p>
      {msg && <p className="sheet-hint">{msg}</p>}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {["all", "visible", "hidden"].map((f) => (
          <button
            key={f}
            type="button"
            className={"chip" + (filter === f ? " active" : "")}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {L[f]}
          </button>
        ))}
      </div>
      {reviews === null ? (
        <p className="lead">{L.loading}</p>
      ) : reviews.length === 0 ? (
        <p className="lead">{L.empty}</p>
      ) : (
        reviews.map((review) => (
          <div key={review.id} className="card" style={{ marginBottom: "0.75rem" }}>
            <p style={{ margin: 0, fontWeight: 800 }}>
              {review.merchant_nama || "—"} · ★ {Number(review.stars).toFixed(1)}
            </p>
            <p style={{ margin: "0.2rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
              {review.customer_name || L.customer}
              {review.created_at
                ? ` · ${new Date(review.created_at).toLocaleString(lang === "en" ? "en-GB" : "id-ID")}`
                : ""}
            </p>
            {review.comment && <p style={{ margin: "0.45rem 0 0" }}>{review.comment}</p>}
            {review.hidden_at && (
              <p style={{ margin: "0.45rem 0 0", fontWeight: 700, color: "#9b1c1c" }}>
                {L.reviewHidden}
                {review.hidden_reason ? ` · ${L.reason}: ${review.hidden_reason}` : ""}
              </p>
            )}
            <div className="mrc-review-reply" style={{ marginTop: "0.6rem" }}>
              <p style={{ margin: 0, fontWeight: 800, color: "#274BA7" }}>{L.reply}</p>
              <p style={{ margin: "0.25rem 0 0" }}>{review.reply || L.noReply}</p>
              {review.reply_hidden_at && (
                <p style={{ margin: "0.35rem 0 0", fontWeight: 700, color: "#9b1c1c" }}>
                  {L.replyHidden}
                  {review.reply_hidden_reason
                    ? ` · ${L.reason}: ${review.reply_hidden_reason}`
                    : ""}
                </p>
              )}
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.65rem" }}>
              {actionButton(review, "review", Boolean(review.hidden_at))}
              {review.reply && actionButton(review, "reply", Boolean(review.reply_hidden_at))}
            </div>
            {confirm?.id === review.id && (
              <div style={{ marginTop: "0.65rem", background: "#fdeeee", borderRadius: 12, padding: "0.65rem 0.85rem" }}>
                <div className="field">
                  <input
                    value={reason}
                    maxLength={500}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={L.reasonPh}
                  />
                </div>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={!reason.trim() || busy === `${review.id}-${confirm.target}`}
                    onClick={() => moderate(review, confirm.target, "hide", reason.trim())}
                    style={{ padding: "0.45rem 1rem" }}
                  >
                    {L.confirmHide}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => { setConfirm(null); setReason(""); }}
                    style={{ padding: "0.45rem 1rem" }}
                  >
                    {L.cancel}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
