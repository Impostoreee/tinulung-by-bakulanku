"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, CHAT_POLL_MS, formatDateTime, customerHeaders, driverHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";

// Chat order driver–penumpang. Hanya dipakai saat order ASSIGNED /
// ARRIVED / IN_TRIP (pemanggil yang memutuskan — komponen ini tidak
// pernah merender dirinya sendiri di luar status itu).
//
// REALTIME: pesan baru diterima lewat WebSocket (Pusher, channel privat
// order — otorisasi pakai sesi backend) dan langsung ditambahkan ke
// daftar; bila WebSocket tidak tersedia, hook otomatis memakai polling
// cerdas ke /orders/[id]/events?since=. Kirim tetap via POST ke
// /orders/[id]/chat — server yang menerbitkan event chat:message.
// Bila API belum live: tampilkan daftar kosong yang jujur + pesan kirim
// gagal dengan penjelasan, bukan balasan otomatis/palsu.
export default function OrderChat({ orderId, role = "customer" }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [text, setText] = useState("");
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

  async function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    const r = await apiFetch(`/orders/${orderId}/chat`, {
      method: "POST",
      headers,
      body: { message: body },
    });
    setSending(false);
    if (r.ok) {
      setText("");
      const list = Array.isArray(r.data) ? r.data : r.data?.messages || null;
      if (list) setMessages(list);
      else setMessages((m) => [...m, { id: `tmp-${Date.now()}`, sender_role: role, message: body, created_at: new Date().toISOString() }]);
    } else {
      setError(r.error === "unavailable"
        ? "Chat belum tersambung — layanan chat belum aktif."
        : "Pesan gagal terkirim. Coba lagi.");
    }
  }

  const mine = (m) => (m.sender_role || "").toLowerCase() === role.toLowerCase()
    || (role === "customer" && (m.sender_role === "CUSTOMER" || m.sender === "customer"))
    || (role === "driver" && (m.sender_role === "DRIVER" || m.sender === "driver"));

  return (
    <div className="chat-box">
      <h3 style={{ marginTop: 0 }}>Chat perjalanan</h3>
      {!loading && !apiDown && (
        <p className="sheet-hint" style={{ marginTop: "-0.5rem" }}>
          {connected
            ? "Live — pesan muncul langsung."
            : transport === "polling"
              ? "Diperbarui berkala — realtime belum aktif."
              : "Menghubungkan…"}
        </p>
      )}
      {loading && <p>Memuat chat…</p>}
      {!loading && apiDown && (
        <p className="sheet-hint">Chat belum tersambung — layanan chat belum aktif. Kamu tetap bisa menghubungi driver lewat nomor yang tertera di detail pesanan.</p>
      )}
      {!loading && !apiDown && messages.length === 0 && (
        <p className="sheet-hint">Belum ada pesan. Sapa driver di sini — chat hanya aktif selama perjalanan berlangsung.</p>
      )}
      <div className="chat-list">
        {messages.map((m) => (
          <div key={m.id || `${m.created_at}-${m.message}`} className={`chat-msg ${mine(m) ? "chat-mine" : "chat-theirs"}`}>
            <p>{m.message || m.text}</p>
            <span>{formatDateTime(m.created_at || m.at)}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {chatClosed && (
        <p className="sheet-hint">Perjalanan sudah selesai / dibatalkan — chat ditutup.</p>
      )}
      <form onSubmit={send} className="chat-form">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Tulis pesan untuk driver…"
          maxLength={500}
          aria-label="Tulis pesan"
          disabled={chatClosed}
        />
        <button className="btn" type="submit" disabled={sending || !text.trim() || chatClosed}>Kirim</button>
      </form>
      {error && <p>{error}</p>}
    </div>
  );
}
