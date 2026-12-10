"use client";
import { useEffect, useState } from "react";
import { apiFetch, getAdminPin, setAdminPin } from "../lib/tinulung-api";

// Gerbang PIN admin: semua halaman /admin minta PIN dulu; PIN dikirim
// sebagai header x-admin-pin dan disimpan di sessionStorage saja.
// Bila backend menjawab 503 → "Admin belum dikonfigurasi — minta pemilik
// mengatur TINULUNG_ADMIN_PIN". Children menerima pin lewat function child.
export default function AdminPinGate({ children }) {
  const [pin, setPin] = useState("");
  const [input, setInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const saved = getAdminPin();
    if (saved) setPin(saved);
  }, []);

  async function submit(e) {
    e.preventDefault();
    const p = input.trim();
    if (!p) return;
    setChecking(true);
    setError("");
    // Verifikasi PIN lewat GET /admin/drivers (endpoint admin paling
    // ringan; tidak ada GET /admin/overview di API).
    const r = await apiFetch("/admin/drivers?status=PENDING", { pin: p });
    setChecking(false);
    if (r.ok) {
      setAdminPin(p);
      setPin(p);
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

  function logout() {
    setAdminPin("");
    setPin("");
    setInput("");
  }

  if (!pin) {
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
          <button className="btn" type="submit" disabled={checking || !input.trim()} style={{ width: "100%" }}>
            {checking ? "Memeriksa…" : "Masuk Admin"}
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
      {typeof children === "function" ? children(pin) : children}
    </>
  );
}
