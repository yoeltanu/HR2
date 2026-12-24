"use client";

import { useCallback, useEffect, useState } from "react";
import AdminLayout from "@/components/layout/AdminLayout";
import { getActiveLevels, getActivePositions } from "@/lib/storage/adminConfig";
import type { Invitation } from "@/lib/storage/manualStore";

const empty = { fullName: "", whatsapp: "", email: "", position: "", other: "", level: "1", deadline: "" };
const input = "w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-cyan-500";

const statusLabel = (i: Invitation) =>
  i.status === "used" ? "Selesai" : i.status === "revoked" ? "Dicabut" : i.status === "expired" || Date.parse(i.deadlineAt) <= Date.now() ? "Kedaluwarsa" : i.startedAt ? "Sedang mengerjakan" : "Belum mulai";

const formatDate = (iso: string) => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });

export default function InvitationsPage() {
  const [form, setForm] = useState(empty);
  const [rows, setRows] = useState<Invitation[]>([]);
  const [positions, setPositions] = useState<string[]>([]);
  const [levels, setLevels] = useState<{ value: number; label: string }[]>([]);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<{ invitation: Invitation; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/invitations", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) return setError(data.message || "Gagal memuat undangan.");
      setRows(data.invitations); // sudah terbaru dulu
    } catch {
      setError("Tidak bisa terhubung ke server.");
    }
  }, []);

  useEffect(() => {
    setPositions(getActivePositions().map((p) => p.label));
    setLevels(getActiveLevels());
    load();
  }, [load]);

  // Pantau status pengerjaan tanpa perlu memuat ulang halaman.
  useEffect(() => {
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const set = (key: keyof typeof empty) => (event: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: event.target.value }));

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setIssued(null);
    setCopied(false);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.fullName,
          whatsapp: form.whatsapp,
          email: form.email,
          positionApplied: form.position === "Lainnya" ? form.other : form.position,
          level: Number(form.level),
          deadlineAt: form.deadline ? new Date(form.deadline).toISOString() : ""
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) return setError(data.message || "Gagal membuat undangan.");
      const inv: Invitation = data.invitation;
      setIssued({
        invitation: inv,
        message: `Halo ${inv.fullName}, silakan kerjakan psikotes Gadgetnio di ${window.location.origin}/test/start , pilih "Punya kode akses dari HR?". Nomor telepon: ${inv.whatsapp}. Kode akses: ${data.code}. Kirim tes sebelum ${formatDate(inv.deadlineAt)}. Kode ini khusus untuk Anda, jangan dibagikan.`
      });
      setForm(empty);
      load();
    } catch {
      setError("Tidak bisa terhubung ke server.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(inv: Invitation) {
    if (!confirm(`Cabut undangan untuk ${inv.fullName}?`)) return;
    setError("");
    try {
      const res = await fetch("/api/admin/invitations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: inv.id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) setError(data.message || "Gagal mencabut undangan.");
    } catch {
      setError("Tidak bisa terhubung ke server.");
    }
    load();
  }

  return (
    <AdminLayout>
      <h1 className="text-3xl font-black text-slate-950">Undangan Manual</h1>
      <p className="mt-1 text-slate-500">
        Hanya untuk kandidat eksternal yang belum terdaftar di ERP. Kandidat ERP ditugaskan dari ERP.
      </p>

      {error && <p className="mt-4 rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}

      {issued && (
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <p className="font-bold">Undangan dibuat. Salin atau kirim sekarang: kode tidak bisa ditampilkan lagi.</p>
          <p className="mt-2 break-words rounded-xl bg-white p-3" data-testid="invitation-message">{issued.message}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(issued.message).then(() => setCopied(true))}
              className="rounded-2xl bg-white px-4 py-3 font-bold text-slate-700"
            >
              {copied ? "Tersalin" : "Salin pesan"}
            </button>
            <a
              href={`https://wa.me/${issued.invitation.whatsapp}?text=${encodeURIComponent(issued.message)}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-2xl bg-emerald-600 px-4 py-3 font-bold text-white"
            >
              Kirim via WhatsApp
            </a>
          </div>
        </div>
      )}

      <form onSubmit={create} className="mt-6 grid gap-4 rounded-3xl bg-white p-5 shadow-sm md:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">Nama lengkap*
          <input className={input} required value={form.fullName} onChange={set("fullName")} />
        </label>
        <label className="text-sm font-medium text-slate-700">Nomor WhatsApp*
          <input className={input} required inputMode="tel" value={form.whatsapp} onChange={set("whatsapp")} />
        </label>
        <label className="text-sm font-medium text-slate-700">Email*
          <input className={input} required type="email" value={form.email} onChange={set("email")} />
        </label>
        <label className="text-sm font-medium text-slate-700">Posisi*
          <select className={input} required value={form.position} onChange={set("position")}>
            <option value="">Pilih posisi</option>
            {positions.map((p) => <option key={p}>{p}</option>)}
          </select>
        </label>
        {form.position === "Lainnya" && (
          <label className="text-sm font-medium text-slate-700">Tulis posisi*
            <input className={input} required value={form.other} onChange={set("other")} />
          </label>
        )}
        <label className="text-sm font-medium text-slate-700">Level tes*
          <select className={input} value={form.level} onChange={set("level")}>
            {levels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">Batas waktu kirim tes*
          <input className={input} required type="datetime-local" value={form.deadline} onChange={set("deadline")} />
        </label>
        <button disabled={busy} className="rounded-2xl bg-cyan-500 px-6 py-3 font-bold text-navy-950 disabled:opacity-60 md:col-span-2">
          {busy ? "Memeriksa ERP…" : "Buat undangan"}
        </button>
      </form>

      <div className="mt-6 overflow-x-auto rounded-3xl bg-white p-4 shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-500">
            <tr>{["Nama", "WhatsApp", "Posisi", "Level", "Batas waktu", "Status", ""].map((h) => <th key={h} className="p-2">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((inv) => (
              <tr key={inv.id} className="border-t border-slate-100">
                <td className="p-2 font-semibold">{inv.fullName}</td>
                <td className="p-2">{inv.whatsapp}</td>
                <td className="p-2">{inv.positionApplied}</td>
                <td className="p-2">{inv.level}</td>
                <td className="p-2">{formatDate(inv.deadlineAt)}</td>
                <td className="p-2">{statusLabel(inv)}</td>
                <td className="p-2">
                  {inv.status === "active" && (
                    <button type="button" onClick={() => revoke(inv)} className="font-bold text-red-600">Cabut</button>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="p-4 text-slate-500">Belum ada undangan.</td></tr>}
          </tbody>
        </table>
      </div>
    </AdminLayout>
  );
}
