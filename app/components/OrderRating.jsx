"use client";
import { useEffect, useState } from "react";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

export const RATING_TAGS = [
  { id: "RAMAH", label: "dash.rating.tag.friendly" },
  { id: "TEPAT_WAKTU", label: "dash.rating.tag.ontime" },
  { id: "AMAN", label: "dash.rating.tag.safe" },
  { id: "NYAMAN", label: "dash.rating.tag.comfortable" },
];

// Rating pasca-perjalanan: bintang 1–5 + tag + komentar + tip opsional.
// Hanya dipakai untuk order COMPLETED yang belum dirating (pemanggil
// yang mengecek). Satu rating per order; POST /api/tinulung/ratings.
// Rating di sini rating asli penumpang — bukan ulasan impor/salinan.
export default function OrderRating({ orderId, onRated }) {
  const { t } = useLanguage();
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState([]);
  const [comment, setComment] = useState("");
  const [tip, setTip] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { setDone(false); setError(""); }, [orderId]);

  function toggleTag(id) {
    setTags((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  }

  async function submit(e) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setError("");
    const tipAmount = tip === "" ? null : Number(tip);
    const r = await apiFetch("/ratings", {
      method: "POST",
      headers: customerHeaders(),
      body: {
        order_id: orderId,
        stars,
        tags,
        comment: comment.trim() || null,
        tip: tipAmount != null && tipAmount > 0 ? tipAmount : null,
      },
    });
    setSending(false);
    if (r.ok) {
      setDone(true);
      if (onRated) onRated();
    } else {
      setError(r.error === "unavailable"
        ? t("dash.rating.unavailable")
        : t("dash.rating.failed"));
    }
  }

  if (done) {
    return (
      <div className="card" style={{ marginTop: "0.75rem" }}>
        <p style={{ margin: 0 }}><strong>{t("dash.rating.done")}</strong> {t("dash.rating.doneSub")}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card rating-box" style={{ marginTop: "0.75rem" }}>
      <h3 style={{ marginTop: 0 }}>{t("dash.rating.title")}</h3>
      <div className="stars" role="radiogroup" aria-label={t("dash.rating.starsLabel")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={"star" + (n <= stars ? " on" : "")}
            onClick={() => setStars(n)}
            aria-label={t("dash.rating.starAria").replace("{n}", String(n))}
            aria-checked={n === stars}
            role="radio"
          >
            ★
          </button>
        ))}
      </div>
      <div className="chips" style={{ margin: "0.75rem 0" }}>
        {RATING_TAGS.map((tag) => (
          <button key={tag.id} type="button" className={"chip" + (tags.includes(tag.id) ? " active" : "")} onClick={() => toggleTag(tag.id)}>
            {t(tag.label)}
          </button>
        ))}
      </div>
      <div className="field">
        <label>{t("dash.rating.commentLabel")}</label>
        <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={t("dash.rating.commentPlaceholder")} />
      </div>
      <div className="field">
        <label>{t("dash.rating.tipLabel")}</label>
        <input type="number" min={0} step={1000} value={tip} onChange={(e) => setTip(e.target.value)} placeholder={t("dash.rating.tipPlaceholder")} />
      </div>
      <button className="btn" type="submit" disabled={sending}>{sending ? t("dash.rating.sending") : t("dash.rating.submit")}</button>
      {error && <p>{error}</p>}
    </form>
  );
}
