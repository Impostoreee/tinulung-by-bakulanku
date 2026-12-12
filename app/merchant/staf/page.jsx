"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg, accessRole,
  MerchantConfirm, isSuspended, MerchantLoadError, useLoadSeq, FieldError,
} from "../merchant-shared";
import { isValidIndonesianMobile } from "../../lib/tinulung-merchant-ui-logic";

// Staf warung (Batch F Fase 1): pemilik mengundang MANAGER/STAFF per
// outlet lewat nomor HP (staf masuk dengan OTP WhatsApp, tanpa kata
// sandi awal), mengubah peran, dan mencabut akses (berlaku
// seketika). Khusus OWNER outlet terpilih — MANAGER/STAFF melihat
// catatan peran (API juga menolak 403).
export default function MerchantStaf() {
  const { tm } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const isOwner = m ? accessRole(m) === "OWNER" : false;
  const suspended = isSuspended(m);
  const merchantId = m?.id || null;
  const [staff, setStaff] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ phone: "", role: "STAFF" });
  const [confirmRevoke, setConfirmRevoke] = useState(null);
  // Konfirmasi sebelum undang/ubah peran: nomor + peran ditampilkan
  // apa adanya supaya salah ketik nomor/peran ketahuan sebelum terkirim.
  const [confirmInvite, setConfirmInvite] = useState(null);
  const [confirmRole, setConfirmRole] = useState(null);
  // Gagal muat dipisah dari error mutasi (bug sisa C).
  const [loadError, setLoadError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const seq = useLoadSeq();
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFieldErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };

  const load = useCallback(async () => {
    if (!merchantId || !isOwner) {
      setStaff([]);
      setInvitations([]);
      setLoadError("");
      return;
    }
    const token = seq.next();
    const r = await apiFetch(
      `/merchants/me/staff?merchant_id=${encodeURIComponent(merchantId)}`,
    );
    if (!seq.isCurrent(token)) return;
    if (r.ok) {
      setStaff(Array.isArray(r.data?.staff) ? r.data.staff : []);
      setInvitations(
        Array.isArray(r.data?.invitations) ? r.data.invitations : [],
      );
      setLoadError("");
    } else {
      setStaff(null);
      setLoadError(tm("mrc.bugC.staffLoadFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }, [merchantId, isOwner, tm, seq]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    setStaff(null); setLoadError(""); setConfirmRevoke(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantId]);

  function invite(e) {
    e.preventDefault();
    if (busy || !merchantId || suspended) return;
    const errs = {};
    if (!form.phone.trim()) errs.phone = tm("mrc.bugC.required");
    else if (!isValidIndonesianMobile(form.phone)) errs.phone = tm("mrc.bugC.phoneInvalid");
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setError(Object.values(errs)[0]);
      const el = document.getElementById(`mrc-staf-${Object.keys(errs)[0]}`);
      if (el) el.focus();
      return;
    }
    setFieldErrors({});
    setMsg(""); setError("");
    setConfirmInvite({
      phone: form.phone.trim(),
      role: form.role,
    });
  }

  async function doInvite() {
    const snapshot = confirmInvite;
    if (!snapshot || busy || !merchantId) return;
    setBusy("invite"); setMsg(""); setError("");
    const r = await apiFetch("/merchants/me/staff", {
      method: "POST",
      body: {
        merchant_id: merchantId,
        phone: snapshot.phone,
        role: snapshot.role,
      },
    });
    setBusy("");
    setConfirmInvite(null);
    if (r.ok) {
      // Undangan selalu pending (bug 5) sampai diterima pemilik
      // nomor lewat OTP — pesan tidak menjanjikan staf aktif.
      setMsg(tm("mrc.staff.invitePending"));
      setForm({ phone: "", role: "STAFF" });
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
    }
  }

  async function revokeInvite(invite) {
    if (busy || suspended) return;
    setBusy(`invite-${invite.id}`); setMsg(""); setError("");
    const r = await apiFetch(`/merchants/me/staff/invitations/${invite.id}`, {
      method: "DELETE",
    });
    setBusy("");
    if (r.ok) {
      setMsg(tm("mrc.staff.inviteRevoked"));
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
      await load();
    }
  }

  async function changeRole(person, role) {
    if (busy || suspended || role === person.role) return;
    setBusy(`role-${person.id}`); setMsg(""); setError("");
    setConfirmRole(null);
    const r = await apiFetch(`/merchants/me/staff/${person.id}`, {
      method: "PATCH",
      body: { role },
    });
    setBusy("");
    if (r.ok) {
      setMsg(tm("mrc.staff.roleSaved"));
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
      await load();
    }
  }

  async function revoke(person) {
    if (busy || suspended) return;
    setBusy(`revoke-${person.id}`); setMsg(""); setError("");
    const r = await apiFetch(`/merchants/me/staff/${person.id}`, { method: "DELETE" });
    setBusy("");
    setConfirmRevoke(null);
    if (r.ok) {
      setMsg(tm("mrc.staff.revoked"));
      await load();
    } else {
      setError(r.error || `HTTP ${r.status}`);
    }
  }

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.staff.title")} />
      <p className="lead">{tm("mrc.staff.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="staf" />
            <Msg msg={msg} error={error} />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.lockedNote")}</p>}
            {!isOwner && <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>}

            {isOwner && (
              <>
                <form onSubmit={invite} className="card" style={{ marginBottom: "1rem" }} noValidate>
                  <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.75rem" }}>
                    {tm("mrc.staff.inviteTitle")}{m.nama ? ` · ${m.nama}` : ""}
                  </h2>
                  <div className="field"><label htmlFor="mrc-staf-phone">{tm("mrc.staff.phone")}</label>
                    <input id="mrc-staf-phone" value={form.phone} disabled={suspended} aria-invalid={fieldErrors.phone ? true : undefined} aria-describedby={fieldErrors.phone ? "mrc-staf-phone-error" : undefined} inputMode="tel" onChange={(e) => set("phone", e.target.value)} placeholder="08…" />
                    <small style={{ color: "#5b6b8c" }}>{tm("mrc.staff.phoneHint")}</small><FieldError id="mrc-staf-phone-error" error={fieldErrors.phone} /></div>
                  <div className="field"><label htmlFor="mrc-staf-role">{tm("mrc.staff.role")}</label>
                    <select
                      id="mrc-staf-role"
                      disabled={suspended}
                      value={form.role}
                      onChange={(e) => set("role", e.target.value)}
                      style={{ width: "100%", padding: "0.55rem 0.7rem", border: "1.5px solid #c9d9f5", borderRadius: 12, background: "#fff", fontWeight: 700 }}
                    >
                      <option value="STAFF">{tm("mrc.role.STAFF")}</option>
                      <option value="MANAGER">{tm("mrc.role.MANAGER")}</option>
                    </select></div>
                  <button type="submit" className="btn" disabled={suspended || busy === "invite"} style={{ width: "100%" }}>
                    {busy === "invite" ? tm("mrc.common.saving") : tm("mrc.staff.invite")}
                  </button>
                </form>

                <div className="card">
                  <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
                    {tm("mrc.staff.listTitle")}
                  </h2>
                  {loadError ? (
                    <MerchantLoadError tm={tm} text={loadError} onRetry={load} />
                  ) : staff === null ? (
                    <p style={{ margin: 0 }}>{tm("mrc.common.loading")}</p>
                  ) : null}
                  {!loadError && staff !== null && staff.length === 0 && (
                    <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.staff.empty")}</p>
                  )}
                  {(staff || []).map((person) => (
                    <div key={person.id} className="mrc-staff-row">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontWeight: 700 }}>{person.name || "—"}</p>
                        <p style={{ margin: "0.15rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
                          {person.phone || ""}
                        </p>
                      </div>
                      <select
                        aria-label={tm("mrc.staff.role")}
                        value={person.role}
                        disabled={suspended || !!busy}
                        onChange={(e) => {
                          const role = e.target.value;
                          if (role !== person.role) {
                            setMsg(""); setError("");
                            setConfirmRole({ person, role });
                          }
                        }}
                      >
                        <option value="STAFF">{tm("mrc.role.STAFF")}</option>
                        <option value="MANAGER">{tm("mrc.role.MANAGER")}</option>
                      </select>
                      <button
                        type="button" className="btn btn-ghost" disabled={suspended || !!busy}
                        style={{ padding: "0.4rem 0.9rem" }}
                        onClick={() => setConfirmRevoke(person)}
                      >
                        {tm("mrc.staff.revoke")}
                      </button>
                      {confirmRevoke?.id === person.id && (
                        <div style={{ flexBasis: "100%", background: "#fdeeee", borderRadius: 12, padding: "0.65rem 0.85rem" }}>
                          <p style={{ margin: "0 0 0.5rem" }}>
                            {tm("mrc.staff.revokeConfirm", { name: person.name || person.phone || "" })}
                          </p>
                          <div style={{ display: "flex", gap: "0.5rem" }}>
                            <button type="button" className="btn" disabled={suspended || !!busy}
                              style={{ padding: "0.45rem 1rem" }} onClick={() => revoke(person)}>
                              {busy === `revoke-${person.id}` ? tm("mrc.common.saving") : tm("mrc.staff.revokeYes")}
                            </button>
                            <button type="button" className="btn btn-ghost" disabled={!!busy}
                              style={{ padding: "0.45rem 1rem" }} onClick={() => setConfirmRevoke(null)}>
                              {tm("mrc.common.cancel")}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="card" style={{ marginTop: "1rem" }}>
                  <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
                    {tm("mrc.staff.pendingTitle")}
                  </h2>
                  {invitations.length === 0 && (
                    <p style={{ margin: 0, color: "#5b6b8c" }}>
                      {tm("mrc.staff.pendingEmpty")}
                    </p>
                  )}
                  {invitations.map((invite) => (
                    <div key={invite.id} className="mrc-invite-row">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontWeight: 700 }}>
                          {invite.phone}{" "}
                          <span className="mrc-invite-badge">
                            {tm(`mrc.role.${invite.role}`)}
                          </span>
                        </p>
                        <p style={{ margin: "0.15rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
                          {tm("mrc.staff.pendingNote", {
                            date: invite.expires_at
                              ? new Date(invite.expires_at).toLocaleDateString()
                              : "-",
                          })}
                        </p>
                      </div>
                      <button
                        type="button" className="btn btn-ghost"
                        disabled={suspended || !!busy}
                        style={{ padding: "0.4rem 0.9rem" }}
                        onClick={() => revokeInvite(invite)}
                      >
                        {tm("mrc.staff.revokeInvite")}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {confirmInvite && (
              <MerchantConfirm
                tm={tm}
                title={tm("mrc.bugA.staffInviteConfirmTitle")}
                text={tm("mrc.bugA.staffInviteConfirm", {
                  phone: confirmInvite.phone,
                  role: tm(`mrc.role.${confirmInvite.role}`),
                })}
                confirmLabel={busy === "invite" ? tm("mrc.common.saving") : tm("mrc.bugA.staffInviteYes")}
                busy={busy === "invite"}
                onConfirm={doInvite}
                onCancel={() => setConfirmInvite(null)}
              />
            )}
            {confirmRole && (
              <MerchantConfirm
                tm={tm}
                title={tm("mrc.bugA.staffRoleConfirmTitle")}
                text={tm("mrc.bugA.staffRoleConfirm", {
                  name: confirmRole.person.name || "—",
                  phone: confirmRole.person.phone || "",
                  from: tm(`mrc.role.${confirmRole.person.role}`),
                  to: tm(`mrc.role.${confirmRole.role}`),
                })}
                confirmLabel={
                  busy === `role-${confirmRole.person.id}`
                    ? tm("mrc.common.saving")
                    : tm("mrc.bugA.staffRoleYes")
                }
                busy={busy === `role-${confirmRole.person.id}`}
                onConfirm={() => changeRole(confirmRole.person, confirmRole.role)}
                onCancel={() => setConfirmRole(null)}
              />
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
