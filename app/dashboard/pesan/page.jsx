"use client";
import DashboardOrderForm from "../../components/DashboardOrderForm";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";

export default function DashboardPesan() {
  const router = useRouter();
  useEffect(() => { if (!getSession()) router.replace("/dashboard/masuk"); }, [router]);
  return (
    <>
      <h1>Pesan</h1>
      <p className="lead">Pesan T-Bike, T-Car, T-Delivere, atau T-Food (segera) — total tarif tampil langsung, tanpa harga per km.</p>
      <DashboardOrderForm />
    </>
  );
}
