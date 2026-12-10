"use client";
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/tinulung-api";

// Gerbang PIN admin: semua halaman /admin minta PIN dulu; PIN ditukar
// sesi ADMIN lewat POST /api/tinulung/auth/admin (migrasi 002) dan
// disimpan sebagai cookie httpOnly — PIN TIDAK LAGI dikirim per-request
// dan TIDAK LAGI disimpan di sessionStorage.
// Bila backend menjawab 503 → "Admin belum dikonfigurasi — minta pemilik
// mengatur TINULUNG_ADMIN_PIN". Children menerima pin lewat function child
// (pin kini selalu "" — dipertahankan demi kompat; halaman /admin memakai
// cookie sesi lewat apiFetch).
export default function AdminPinGate({ children }) {
  const [loggedIn, setLoggedIn] = useState(false);
  const [checking, setChecking] = useState(true);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Sesi admin masih berlaku? (cookie httpOnly dibaca server.)
    apiFetch("/auth/me").then((r) => {
      setLoggedIn(Boolean(r.ok && r.data?.user?.role === "ADMIN"));
      setChecking(false);
    });
  }, []);

  async function submit(e) {
    e.preventDefault();
    const p = input.trim();
    if (!p) return;
    setBusy(true);
    setError("");
    const r = await apiFetch("/auth/admin", { method: "POST", body: { pin: p } });
    setBusy(false);
    if (r.ok) {
      setLoggedIn(true);
      setInput("");
    } else if (r.error === "not-configured") {
      setError("Admin belum dikonfigurasi — minta pemilik mengatur TINULUNG_ADMIN_PIN.");
    } else if (r.error === "unavailable") {
      setError("Layanan admin belum tersambung — coba lagi nanti.");
    } else if (r.status === 401 || r.status === 403) {
      setError("PIN salah. Coba lagi.");
    } else {
      setError("PIN belum bisa diverifikasi. Coba lagi.");
    }
  }

  async function logout() {
    await apiFetch("/auth/logout", { method: "POST", body: {} });
    setLoggedIn(false);
    setInput("");
  }

  if (checking) {
    return <p>Memeriksa sesi admin…</p>;
  }

  if (!loggedIn) {
    return (
      <div className="card auth-card" style={{ maxWidth: 440, margin: "0 auto" }}>
        <h1 style={{ fontSize: "1.5rem" }}>Admin Tinulung</h1>
        <p className="lead">Masukkan PIN admin untuk melanjutkan.</p>
        <form onSubmit={submit}>
          <div className="field">
            <label>PIN admin</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="••••••"
            />
          </div>
          <button className="btn" type="submit" disabled={busy || !input.trim()} style={{ width: "100%" }}>
            {busy ? "Memeriksa…" : "Masuk Admin"}
          </button>
        </form>
        {error && <p>{error}</p>}
        <p style={{ fontSize: "0.85rem" }}>PIN diatur pemilik lewat environment TINULUNG_ADMIN_PIN di server.</p>
      </div>
    );
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
        <button type="button" className="btn btn-ghost" onClick={logout}>Keluar Admin</button>
      </div>
      {typeof children === "function" ? children("") : children}
    </>
  );
}
