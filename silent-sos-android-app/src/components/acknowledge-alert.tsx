"use client";

import { useState } from "react";

type AckDetail = {
  deliveryId: string;
  deliveryStatus: string;
  deliveryAcknowledgedAt: string | null;
  ackToken: string;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  alertId: string;
  alertStatus: string;
  alertLevel: number;
  triggerSource: string;
  mapsUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  alertSentAt: string | null;
  alertAcknowledgedAt: string | null;
};

function formatDate(value: string | null) {
  if (!value) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "full",
    timeStyle: "medium",
  }).format(new Date(value));
}

export default function AcknowledgeAlert({ detail, token }: { detail: AckDetail; token: string }) {
  const [current, setCurrent] = useState(detail);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function acknowledge() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/acknowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json()) as
        | { ok: true; data: AckDetail }
        | { ok: false; error: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.ok ? "Acknowledgement failed." : payload.error);
      }

      setCurrent(payload.data);
      setMessage("Acknowledgement sent. Silent SOS+ will stop Phase 2 escalation for this alert.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not acknowledge alert.");
    } finally {
      setBusy(false);
    }
  }

  const acknowledged = Boolean(current.deliveryAcknowledgedAt || current.alertAcknowledgedAt);

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,#fee2e2,transparent_32rem),linear-gradient(135deg,#f8fafc,#e0f2fe)] px-4 py-8 text-slate-950">
      <section className="mx-auto max-w-2xl rounded-[2rem] border border-white/70 bg-white/95 p-6 shadow-2xl shadow-slate-200 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.2em] text-rose-500">Silent SOS+</p>
            <h1 className="mt-3 text-3xl font-black sm:text-5xl">Emergency alert acknowledgement</h1>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${acknowledged ? "bg-emerald-100 text-emerald-800 ring-emerald-200" : "bg-rose-100 text-rose-800 ring-rose-200"}`}>
            {acknowledged ? "seen" : "needs response"}
          </span>
        </div>

        <div className="mt-6 rounded-3xl bg-slate-50 p-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Contact</dt>
              <dd className="mt-1 font-black">{current.contactName ?? "Trusted contact"}</dd>
              <dd className="text-sm text-slate-600">{current.contactPhone ?? "No phone on file"}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Alert sent</dt>
              <dd className="mt-1 font-black">{formatDate(current.alertSentAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Level</dt>
              <dd className="mt-1 font-black">Level {current.alertLevel}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Trigger</dt>
              <dd className="mt-1 font-black capitalize">{current.triggerSource.replaceAll("_", " ")}</dd>
            </div>
          </dl>
        </div>

        {current.mapsUrl ? (
          <a className="mt-6 inline-flex w-full justify-center rounded-2xl bg-slate-950 px-5 py-4 text-sm font-black text-white transition hover:bg-slate-800" href={current.mapsUrl} rel="noreferrer" target="_blank">
            Open shared location
          </a>
        ) : (
          <p className="mt-6 rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-800">Location was unavailable when this alert was sent.</p>
        )}

        <button
          className="mt-4 inline-flex w-full justify-center rounded-2xl bg-rose-500 px-5 py-4 text-sm font-black text-white shadow-xl shadow-rose-100 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:bg-slate-400"
          disabled={busy || acknowledged}
          onClick={acknowledge}
          type="button"
        >
          {acknowledged ? "Already acknowledged" : busy ? "Sending acknowledgement..." : "I see this alert"}
        </button>

        {(message || error) && (
          <p className={`mt-4 rounded-2xl p-4 text-sm font-semibold ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>
            {error ?? message}
          </p>
        )}

        <p className="mt-6 text-xs leading-5 text-slate-500">
          If this is an active emergency, contact the user directly and follow local emergency guidance. This MVP does not auto-dial emergency services.
        </p>
      </section>
    </main>
  );
}
