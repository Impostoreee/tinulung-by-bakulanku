"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, CHAT_POLL_MS, formatDateTime, customerHeaders, driverHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import { useLanguage } from "./LanguageProvider";

// Chat order driver–penumpang. Hanya dipakai saat order ASSIGNED /
// ARRIVED / IN_TRIP (pemanggil yang memutuskan — komponen ini tidak
// pernah merender dirinya sendiri di luar status itu), KECUALI sebagai
// riwayat baca-saja: GET chat order selesai/batal tetap mengembalikan
// pesan + chat_closed, dan form dikunci.
//
// LAMPIRAN (migrasi 020): pesan boleh membawa satu lampiran — gambar
// JPG/PNG/WebP (tampil thumbnail di bubble) atau dokumen PDF (tautan
// unduh), maks 5 MB. Dikirim sebagai multipart ke POST /chat yang sama
// (teks + file, atau file saja); teks saja tetap JSON seperti dulu.
//
// REALTIME: pesan baru diterima lewat WebSocket (Pusher, channel privat
// order — otorisasi pakai sesi backend) dan langsung ditambahkan ke
// daftar; bila WebSocket tidak tersedia, hook otomatis memakai polling
// cerdas ke /orders/[id]/events?since=. Kirim tetap via POST ke
// /orders/[id]/chat — server yang menerbitkan event chat:message.
// Bila API belum live: tampilkan daftar kosong yang jujur + pesan kirim
// gagal dengan penjelasan, bukan balasan otomatis/palsu.

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const ATTACHMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];
const ATTACHMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function OrderChat({ orderId, role = "customer" }) {
  const { lang, t } = useLanguage();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [chatClosed, setChatClosed] = useState(false);
  const bottomRef = useRef(null);

  const headers = role === "driver" ? driverHeaders() : customerHeaders();

  const { transport, connected } = useTinulungRealtime({
    orderId,
    enabled: Boolean(orderId),
    pollIntervalMs: CHAT_POLL_MS,
    onChatMessage: (m) => {
      if (!m) return;
      // Dedupe: pesan yang baru dikirim pengirim sendiri sudah
      // ditambahkan dari respons POST, lalu datang lagi lewat WS.
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
    },
    onOrderStatus: (s) => {
      if (s?.status === "COMPLETED" || s?.status === "CANCELLED") setChatClosed(true);
    },
  });

  // Muat riwayat sekali saat dibuka (bukan polling — live update lewat hook).
  useEffect(() => {
    if (!orderId) { setLoading(false); setApiDown(true); return; }
    let cancelled = false;
    (async () => {
      const r = await apiFetch(`/orders/${orderId}/chat`, { headers });
      if (cancelled) return;
      if (r.ok) {
        const list = Array.isArray(r.data) ? r.data : r.data?.messages || [];
        setMessages(list);
        if (r.data && r.data.chat_closed) setChatClosed(true);
        setApiDown(false);
      } else {
        setApiDown(true);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  function pickFile(f) {
    setError("");
    if (!f) { setFile(null); return; }
    const ext = String(f.name || "").split(".").pop()?.toLowerCase();
    const typeOk = ATTACHMENT_MIME_TYPES.includes(f.type) ||
      ["jpg", "jpeg", "png", "webp", "pdf"].includes(ext);
    if (!typeOk) { setError(t("dash.orderchat.attachInvalid")); return; }
    if (f.size > MAX_ATTACHMENT_BYTES) { setError(t("dash.orderchat.attachTooBig")); return; }
    setFile(f);
  }

  async function send(e) {
    e.preventDefault();
    const body = text.trim();
    if ((!body && !file) || sending) return;
    setSending(true);
    setError("");
    if (file) {
      // Multipart: teks (opsional) + file. fetch langsung — apiFetch
      // selalu mengirim JSON.
      const form = new FormData();
      if (body) form.append("message", body);
      form.append("file", file);
      let res = null;
      let raw = null;
      try {
        res = await fetch(`/api/tinulung/orders/${orderId}/chat`, {
          method: "POST",
          credentials: "include",
          body: form,
        });
        try { raw = await res.json(); } catch { raw = null; }
      } catch {
        res = null;
      }
      setSending(false);
      if (res && res.ok) {
        const sent = raw?.data?.message || null;
        setText("");
        setFile(null);
        if (sent) {
          setMessages((m) => (m.some((x) => x.id === sent.id) ? m : [...m, sent]));
        } else {
          setMessages((m) => [...m, { id: `tmp-${Date.now()}`, sender_role: role, message: body, created_at: new Date().toISOString() }]);
        }
      } else if (res && res.status === 409) {
        setChatClosed(true);
        setError(t("dash.orderchat.closed"));
      } else {
        setError(!res ? t("dash.orderchat.downShort") : t("dash.orderchat.attachFailed"));
      }
      return;
    }
    const r = await apiFetch(`/orders/${orderId}/chat`, {
      method: "POST",
      headers,
      body: { message: body },
    });
    setSending(false);
    if (r.ok) {
      setText("");
      const sent = r.data?.message || null;
      if (sent) {
        setMessages((m) => (m.some((x) => x.id === sent.id) ? m : [...m, sent]));
      } else {
        const list = Array.isArray(r.data) ? r.data : r.data?.messages || null;
        if (list) setMessages(list);
        else setMessages((m) => [...m, { id: `tmp-${Date.now()}`, sender_role: role, message: body, created_at: new Date().toISOString() }]);
      }
    } else if (r.status === 409) {
      setChatClosed(true);
      setError(t("dash.orderchat.closed"));
    } else {
      setError(r.error === "unavailable"
        ? t("dash.orderchat.downShort")
        : t("dash.orderchat.sendFailed"));
    }
  }

  const mine = (m) => (m.sender_role || "").toLowerCase() === role.toLowerCase()
    || (role === "customer" && (m.sender_role === "CUSTOMER" || m.sender === "customer"))
    || (role === "driver" && (m.sender_role === "DRIVER" || m.sender === "driver"));

  return (
    <div className="chat-box">
      <h3 style={{ marginTop: 0 }}>{t("dash.orderchat.title")}</h3>
      {!loading && !apiDown && (
        <p className="sheet-hint" style={{ marginTop: "-0.5rem" }}>
          {connected
            ? t("dash.orderchat.live")
            : transport === "polling"
              ? t("dash.orderchat.polling")
              : t("dash.orderchat.connecting")}
        </p>
      )}
      {loading && <p>{t("dash.orderchat.loading")}</p>}
      {!loading && apiDown && (
        <p className="sheet-hint">{t("dash.orderchat.down")}</p>
      )}
      {!loading && !apiDown && messages.length === 0 && (
        <p className="sheet-hint">{t("dash.orderchat.empty")}</p>
      )}
      <div className="chat-list">
        {messages.map((m) => (
          <div key={m.id || `${m.created_at}-${m.message}`} className={`chat-msg ${mine(m) ? "chat-mine" : "chat-theirs"}`}>
            {m.attachment?.type === "image" ? (
              <a href={m.attachment.url} target="_blank" rel="noreferrer">
                <img src={m.attachment.url} alt={m.attachment.name || t("dash.orderchat.photoLabel")} className="chat-attach-img" />
              </a>
            ) : m.attachment ? (
              <a href={m.attachment.url} target="_blank" rel="noreferrer" className="chat-attach-file">
                {m.attachment.name || t("dash.orderchat.fileLabel")}
                {m.attachment.size_bytes ? ` · ${formatBytes(m.attachment.size_bytes)}` : ""}
              </a>
            ) : null}
            {m.message || m.text ? <p>{m.message || m.text}</p> : null}
            <span>{formatDateTime(m.created_at || m.at, lang)}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {chatClosed && (
        <p className="sheet-hint">{t("dash.orderchat.closed")}</p>
      )}
      <form onSubmit={send} className="chat-form">
        <label className="btn btn-ghost chat-attach-btn" title={t("dash.orderchat.attachLabel")} style={{ cursor: chatClosed || sending ? "not-allowed" : "pointer", opacity: chatClosed || sending ? 0.6 : 1 }}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.49-8.48" />
          </svg>
          <input
            type="file"
            accept={ATTACHMENT_ACCEPT}
            style={{ display: "none" }}
            disabled={chatClosed || sending}
            onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }}
          />
        </label>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={role === "driver" ? t("dash.orderchat.placeholderDriver") : t("dash.orderchat.placeholder")}
          maxLength={500}
          aria-label={t("dash.orderchat.inputLabel")}
          disabled={chatClosed}
        />
        <button className="btn" type="submit" disabled={sending || (!text.trim() && !file) || chatClosed}>{t("dash.orderchat.send")}</button>
      </form>
      {file && (
        <p style={{ fontSize: "0.85rem", margin: "0.5rem 0 0" }}>
          {t("dash.orderchat.attachPicked")}: {file.name} ({formatBytes(file.size)}){" "}
          <button type="button" onClick={() => setFile(null)} style={{ background: "none", border: 0, cursor: "pointer", color: "#274ba7", fontWeight: 700 }}>✕</button>
        </p>
      )}
      {error && <p>{error}</p>}
    </div>
  );
}
