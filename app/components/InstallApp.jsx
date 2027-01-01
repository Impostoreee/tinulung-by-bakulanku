"use client";
import { useEffect, useState } from "react";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";
import {
  getInstallState,
  subscribeInstallState,
  promptInstall,
  shouldShowInstall,
  isStandaloneDisplay,
  isIosDevice,
  readDismissedAt,
  rememberDismissal,
} from "../lib/pwa-install";

// Tombol "Pasang aplikasi" PWA customer (Diioskyy 1 Jan 2027).
// variant "card": kartu di Beranda, bisa ditutup, jeda 14 hari
// sesudah ditutup/ditolak. variant "row": baris manual di Profil,
// tetap ada selama bisa dipasang. Sembunyi bila sudah terpasang
// (standalone) atau browser tidak mendukung dan bukan iOS.
export default function InstallApp({ variant = "card" }) {
  const { t } = useLanguage();
  const [ready, setReady] = useState(false);
  const [hasPrompt, setHasPrompt] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  const [dismissedAt, setDismissedAt] = useState(null);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sync = () => {
      const state = getInstallState();
      setHasPrompt(state.hasPrompt);
      setInstalled(state.installed);
    };
    sync();
    setStandalone(isStandaloneDisplay({
      displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
      navigatorStandalone: Boolean(window.navigator.standalone),
    }));
    setIos(isIosDevice({
      userAgent: window.navigator.userAgent || "",
      platform: window.navigator.platform || "",
      maxTouchPoints: window.navigator.maxTouchPoints || 0,
    }));
    setDismissedAt(readDismissedAt());
    setReady(true);
    return subscribeInstallState(sync);
  }, []);

  if (!ready || installed) return null;
  const manual = variant === "row";
  if (!shouldShowInstall({ standalone, hasPrompt, ios, dismissedAt, manual })) return null;

  async function onInstall() {
    if (busy) return;
    if (!hasPrompt && ios) {
      setShowIosHelp((v) => !v);
      return;
    }
    setBusy(true);
    const outcome = await promptInstall();
    setBusy(false);
    if (outcome === "dismissed" && !manual) {
      rememberDismissal();
      setDismissedAt(Date.now());
    }
  }

  function onDismiss() {
    rememberDismissal();
    setDismissedAt(Date.now());
  }

  const iosHelp = showIosHelp && ios && !hasPrompt && (
    <p className="install-app-ios" role="note">
      <ServiceIcon name="share" size={16} />
      <span>{t("home.installIosHelp")}</span>
    </p>
  );

  if (manual) {
    return (
      <div className="install-app-row-wrap">
        <button
          type="button"
          className="ui-row install-app-row"
          onClick={onInstall}
          disabled={busy}
          aria-expanded={ios && !hasPrompt ? showIosHelp : undefined}
          aria-label={t("home.installAria")}
        >
          <span className="ui-tile ui-tile--gray" aria-hidden="true">
            <ServiceIcon name="download" size={20} />
          </span>
          <span className="ui-row-main">
            <span className="ui-row-title">{t("home.installTitle")}</span>
            <span className="ui-row-sub">{t("home.installSub")}</span>
          </span>
          <span className="ui-row-chevron" aria-hidden="true">
            <ServiceIcon name="chevron" size={18} />
          </span>
        </button>
        {iosHelp}
      </div>
    );
  }

  return (
    <section className="install-app-card" aria-label={t("home.installAria")}>
      <span className="install-app-icon" aria-hidden="true">
        <ServiceIcon name="download" size={22} />
      </span>
      <span className="install-app-main">
        <b>{t("home.installTitle")}</b>
        <span>{t("home.installSub")}</span>
        {iosHelp}
      </span>
      <button
        type="button"
        className="install-app-btn"
        onClick={onInstall}
        disabled={busy}
        aria-expanded={ios && !hasPrompt ? showIosHelp : undefined}
      >
        {busy ? t("home.installBusy") : t("home.installCta")}
      </button>
      <button
        type="button"
        className="install-app-close"
        onClick={onDismiss}
        aria-label={t("home.installDismiss")}
      >
        <ServiceIcon name="x" size={16} />
      </button>
    </section>
  );
}
