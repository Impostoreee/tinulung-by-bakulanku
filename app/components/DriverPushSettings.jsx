"use client";
import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "../components/LanguageProvider";
import { driverDict } from "../lib/i18n/driver";
import {
  pushSupported,
  pushPermission,
  getPushStatus,
  enablePush,
  disablePush,
} from "../lib/tinulung-push-client";

// Notifikasi push tawaran order (11 Des 2026, Paket 3) — dipakai di
// Pengaturan dashboard driver. Tanpa push, tawaran order hanya masuk
// saat aplikasi terbuka (polling 5 detik / Pusher); dengan push,
// service worker menampilkan notifikasi walau aplikasi tertutup.
// Status: "loading" | "unsupported" | "not-configured" | "denied" |
// "off" | "on" — selalu status PERANGKAT INI (endpoint browser ini
// dikirim saat cek status; klaster A poin 5). API:
// GET /drivers/me/push/status?endpoint=...,
// POST /drivers/me/push/subscribe|unsubscribe.
export default function DriverPushSettings() {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars)
      for (const [k, v] of Object.entries(vars))
        s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [state, setState] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const refresh = useCallback(async () => {
    if (!pushSupported()) {
      setState("unsupported");
      return;
    }
    try {
      const status = await getPushStatus();
      if (!status.configured) {
        setState("not-configured");
        return;
      }
      if (pushPermission() === "denied") {
        setState("denied");
        return;
      }
      setState((status.device_subscribed ?? status.subscribed) ? "on" : "off");
    } catch {
      // Gagal jaringan/server BUKAN "tidak didukung" — jujur + coba lagi.
      setState("error");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      if (state === "on") {
        await disablePush();
        // Baca ulang status perangkat ini dari server (jujur, bukan
        // asumsi lokal) sebelum menampilkan pesan hasil.
        await refresh();
        setMsg(td("drv.push.offMsg"));
      } else {
        await enablePush();
        await refresh();
        setMsg(td("drv.push.onMsg"));
      }
    } catch (err) {
      const code = String(err?.message || "");
      if (code === "unsupported") setState("unsupported");
      else if (code === "not-configured") setState("not-configured");
      else if (code === "denied") setState("denied");
      else setMsg(td("drv.push.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") {
    return <p className="sheet-hint">{td("drv.push.loading")}</p>;
  }
  if (state === "unsupported") {
    return (
      <>
        <p className="sheet-hint" style={{ marginTop: 0 }}>{td("drv.push.unsupported")}</p>
      </>
    );
  }
  if (state === "error") {
    return (
      <>
        <p className="sheet-hint" style={{ marginTop: 0 }}>{td("drv.push.statusError")}</p>
        <p style={{ marginTop: "0.5rem" }}>
          <button type="button" className="btn" onClick={refresh}>{td("drv.chat.retry")}</button>
        </p>
      </>
    );
  }
  if (state === "not-configured") {
    return (
      <>
        <p className="sheet-hint" style={{ marginTop: 0 }}>{td("drv.push.notConfigured")}</p>
      </>
    );
  }
  return (
    <>
      <div className="drv-account-row">
        <span>{td("drv.push.title")}</span>
        <span>{state === "on" ? td("drv.push.on") : state === "denied" ? td("drv.push.denied") : td("drv.push.off")}</span>
      </div>
      <p className="sheet-hint">{td("drv.push.hint")}</p>
      {state === "denied" && (
        <p className="sheet-hint">{td("drv.push.deniedHint")}</p>
      )}
      {state !== "denied" && (
        <p style={{ marginTop: "0.5rem" }}>
          <button type="button" className="btn" disabled={busy} onClick={toggle}>
            {busy
              ? td("drv.push.busy")
              : state === "on"
                ? td("drv.push.disable")
                : td("drv.push.enable")}
          </button>
        </p>
      )}
      {msg && <p>{msg}</p>}
    </>
  );
}
