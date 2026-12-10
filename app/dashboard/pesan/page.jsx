"use client";
import DashboardOrderForm from "../../components/DashboardOrderForm";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";
import { useLanguage } from "../../components/LanguageProvider";

export default function DashboardPesan() {
  const { t } = useLanguage();
  const router = useRouter();
  useEffect(() => { if (!getSession()) router.replace("/dashboard/masuk"); }, [router]);
  return (
    <>
      <h1>{t("dash.order.title")}</h1>
      <p className="lead">{t("dash.order.lead")}</p>
      <DashboardOrderForm />
    </>
  );
}
