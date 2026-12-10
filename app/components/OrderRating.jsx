"use client";
import { useEffect, useState } from "react";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";

export const RATING_TAGS = [
  { id: "RAMAH", label: "Ramah" },
  { id: "TEPAT_WAKTU", label: "Tepat waktu" },
  { id: "AMAN", label: "Berkendara aman" },
  { id: "NYAMAN", label: "Nyaman" },
];

// Rating pasca-perjalanan: bintang 1–5 + tag + komentar + tip opsional.
// Hanya dipakai untuk order COMPLETED yang belum dirating (pemanggil
// yang mengecek). Satu rating per order; POST /api/tinulung/ratings.
// Rating di sini rating asli penumpang — bukan ulasan impor/salinan.
export default function OrderRating({ orderId, onRated }) {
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
        ? "Rating belum bisa dikirim — layanan rating belum aktif."
        : "Rating gagal dikirim. Coba lagi.");
    }
  }

  if (done) {
    return (
      <div className="card" style={{ marginTop: "0.75rem" }}>
        <p style={{ margin: 0 }}><strong>Terima kasih atas penilaianmu!</strong> Ratingmu membantu driver dan penumpang lain.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card rating-box" style={{ marginTop: "0.75rem" }}>
      <h3 style={{ marginTop: 0 }}>Beri penilaian untuk perjalanan ini</h3>
      <div className="stars" role="radiogroup" aria-label="Bintang 1 sampai 5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={"star" + (n <= stars ? " on" : "")}
            onClick={() => setStars(n)}
            aria-label={`${n} bintang`}
            aria-checked={n === stars}
            role="radio"
          >
            ★
          </button>
        ))}
      </div>
      <div className="chips" style={{ margin: "0.75rem 0" }}>
        {RATING_TAGS.map((t) => (
          <button key={t.id} type="button" className={"chip" + (tags.includes(t.id) ? " active" : "")} onClick={() => toggleTag(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="field">
        <label>Komentar (opsional)</label>
        <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder="Ceritakan perjalananmu…" />
      </div>
      <div className="field">
        <label>Tip untuk driver (opsional, Rp)</label>
        <input type="number" min={0} step={1000} value={tip} onChange={(e) => setTip(e.target.value)} placeholder="cth. 5000" />
      </div>
      <button className="btn" type="submit" disabled={sending}>{sending ? "Mengirim…" : "Kirim penilaian"}</button>
      {error && <p>{error}</p>}
    </form>
  );
}
