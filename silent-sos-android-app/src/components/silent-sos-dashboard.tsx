"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DashboardPayload } from "@/lib/sos-store";

type PermissionStateLabel = "unknown" | "granted" | "denied" | "android-only" | "unsupported";

type CancelWindow = {
  source: "manual_button" | "shake_sequence";
  remaining: number;
};

const CANCEL_SECONDS = 10;
const SHAKE_WINDOW_MS = 2_000;
const REQUIRED_SHAKES = 3;
const SHAKE_SPEED_THRESHOLD = 1_850;

function formatDate(value: string | null) {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function statusTone(status: string) {
  if (status === "acknowledged") return "bg-emerald-100 text-emerald-800 ring-emerald-200";
  if (status === "level_1_sent") return "bg-rose-100 text-rose-800 ring-rose-200";
  if (status === "canceled") return "bg-slate-100 text-slate-700 ring-slate-200";
  return "bg-amber-100 text-amber-800 ring-amber-200";
}

function Pill({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${className}`}>
      {children}
    </span>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-3xl border border-white/70 bg-white/90 p-6 shadow-xl shadow-slate-200/70 ${className}`}>{children}</section>;
}

async function parseApiResponse(response: Response) {
  const payload = (await response.json().catch(() => null)) as
    | { ok: true; data: DashboardPayload }
    | { ok: false; error: string }
    | null;

  if (!response.ok || !payload || !payload.ok) {
    throw new Error(payload && !payload.ok ? payload.error : "Silent SOS+ request failed.");
  }

  return payload.data;
}

function getCurrentLocation(): Promise<{ latitude?: number; longitude?: number; accuracy?: number }> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({});
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
      },
      () => resolve({}),
      { enableHighAccuracy: true, timeout: 8_000, maximumAge: 10_000 },
    );
  });
}

export default function SilentSosDashboard({ initialData }: { initialData: DashboardPayload }) {
  const [data, setData] = useState(initialData);
  const [form, setForm] = useState({ name: "", phone: "", relationship: "" });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelWindow, setCancelWindow] = useState<CancelWindow | null>(null);
  const [triggering, setTriggering] = useState(false);
  const [shakeCount, setShakeCount] = useState(0);
  const [fakeMode, setFakeMode] = useState(false);
  const [permissionState, setPermissionState] = useState<Record<string, PermissionStateLabel>>({
    location: "unknown",
    notifications: "unknown",
    motion: "unknown",
    cameraMic: "unknown",
    sms: "android-only",
    contacts: "android-only",
    backgroundLocation: "android-only",
  });

  const motionRef = useRef({ lastSum: 0, lastTime: 0, shakeTimes: [] as number[] });
  const hiddenTapRef = useRef(0);

  const contactsReady = data.contacts.length >= 2;
  const maxContactsReached = data.contacts.length >= 5;
  const lastAlert = data.alerts[0];

  const armedTone = data.settings.armed
    ? "bg-emerald-500 text-white shadow-emerald-200"
    : "bg-slate-900 text-white shadow-slate-300";

  const dashboardHealth = useMemo(() => {
    const checks = [contactsReady, data.settings.armed, data.settings.shakeEnabled];
    const passed = checks.filter(Boolean).length;
    return Math.round((passed / checks.length) * 100);
  }, [contactsReady, data.settings.armed, data.settings.shakeEnabled]);

  const applyDashboard = useCallback((nextData: DashboardPayload) => {
    setData(nextData);
  }, []);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/contacts", { cache: "no-store" });
    applyDashboard(await parseApiResponse(response));
  }, [applyDashboard]);

  const updateSettings = useCallback(
    async (settings: { armed?: boolean; shakeEnabled?: boolean; retentionDays?: number; regionRecordingEnabled?: boolean }) => {
      setBusy(true);
      setError(null);
      try {
        const response = await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(settings),
        });
        applyDashboard(await parseApiResponse(response));
        setMessage("Settings updated.");
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Could not update settings.");
      } finally {
        setBusy(false);
      }
    },
    [applyDashboard],
  );

  const confirmSos = useCallback(
    async (source: CancelWindow["source"]) => {
      setTriggering(true);
      setError(null);
      setMessage("Cancel window expired. Sending Level 1 SOS now...");

      try {
        const location = await getCurrentLocation();
        const response = await fetch("/api/sos/trigger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ triggerSource: source, ...location }),
        });
        applyDashboard(await parseApiResponse(response));
        setMessage("Level 1 SOS sent to trusted contacts. Acknowledgement links were generated.");
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "SOS delivery failed.");
      } finally {
        setTriggering(false);
        setCancelWindow(null);
      }
    },
    [applyDashboard],
  );

  const startCancelWindow = useCallback(
    (source: CancelWindow["source"]) => {
      if (cancelWindow || triggering) return;
      setError(null);

      if (!contactsReady) {
        setError("Add at least 2 trusted contacts before arming or sending an SOS.");
        return;
      }

      setMessage("SOS trigger detected. Use the disguised cancel window if this was accidental.");
      setCancelWindow({ source, remaining: CANCEL_SECONDS });
    },
    [cancelWindow, contactsReady, triggering],
  );

  useEffect(() => {
    if (!cancelWindow) return;

    if (cancelWindow.remaining <= 0) {
      void confirmSos(cancelWindow.source);
      return;
    }

    const timer = window.setTimeout(() => {
      setCancelWindow((current) =>
        current ? { ...current, remaining: Math.max(0, current.remaining - 1) } : current,
      );
    }, 1_000);

    return () => window.clearTimeout(timer);
  }, [cancelWindow, confirmSos]);

  useEffect(() => {
    if (!data.settings.armed || !data.settings.shakeEnabled || cancelWindow || triggering) {
      return;
    }

    function onMotion(event: DeviceMotionEvent) {
      const acceleration = event.accelerationIncludingGravity;
      if (!acceleration) return;

      const now = Date.now();
      const sum = (acceleration.x ?? 0) + (acceleration.y ?? 0) + (acceleration.z ?? 0);

      if (!motionRef.current.lastTime) {
        motionRef.current = { ...motionRef.current, lastSum: sum, lastTime: now };
        return;
      }

      const diff = now - motionRef.current.lastTime;
      if (diff < 60) return;

      const speed = (Math.abs(sum - motionRef.current.lastSum) / diff) * 10_000;
      motionRef.current.lastSum = sum;
      motionRef.current.lastTime = now;

      if (speed < SHAKE_SPEED_THRESHOLD) return;

      const shakeTimes = [...motionRef.current.shakeTimes, now].filter((time) => now - time <= SHAKE_WINDOW_MS);
      motionRef.current.shakeTimes = shakeTimes;
      setShakeCount(shakeTimes.length);

      if (shakeTimes.length >= REQUIRED_SHAKES) {
        motionRef.current.shakeTimes = [];
        setShakeCount(0);
        startCancelWindow("shake_sequence");
      }
    }

    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [cancelWindow, data.settings.armed, data.settings.shakeEnabled, startCancelWindow, triggering]);

  async function addContact(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      applyDashboard(await parseApiResponse(response));
      setForm({ name: "", phone: "", relationship: "" });
      setMessage("Trusted contact saved.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save contact.");
    } finally {
      setBusy(false);
    }
  }

  async function removeContact(contactId: string) {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`/api/contacts/${contactId}`, { method: "DELETE" });
      applyDashboard(await parseApiResponse(response));
      setMessage("Trusted contact removed.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not remove contact.");
    } finally {
      setBusy(false);
    }
  }

  async function requestLocation() {
    if (!navigator.geolocation) {
      setPermissionState((current) => ({ ...current, location: "unsupported" }));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      () => setPermissionState((current) => ({ ...current, location: "granted" })),
      () => setPermissionState((current) => ({ ...current, location: "denied" })),
      { enableHighAccuracy: true, timeout: 6_000 },
    );
  }

  async function requestNotifications() {
    if (!("Notification" in window)) {
      setPermissionState((current) => ({ ...current, notifications: "unsupported" }));
      return;
    }

    const permission = await Notification.requestPermission();
    setPermissionState((current) => ({ ...current, notifications: permission === "granted" ? "granted" : "denied" }));
  }

  async function requestMotion() {
    const motionConstructor = window.DeviceMotionEvent as (typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<PermissionState>;
    }) | undefined;

    if (!motionConstructor) {
      setPermissionState((current) => ({ ...current, motion: "unsupported" }));
      return;
    }

    if (typeof motionConstructor.requestPermission === "function") {
      const permission = await motionConstructor.requestPermission().catch(() => "denied" as PermissionState);
      setPermissionState((current) => ({ ...current, motion: permission === "granted" ? "granted" : "denied" }));
      return;
    }

    setPermissionState((current) => ({ ...current, motion: "granted" }));
  }

  async function requestCameraMic() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionState((current) => ({ ...current, cameraMic: "unsupported" }));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      stream.getTracks().forEach((track) => track.stop());
      setPermissionState((current) => ({ ...current, cameraMic: "granted" }));
    } catch {
      setPermissionState((current) => ({ ...current, cameraMic: "denied" }));
    }
  }

  if (fakeMode) {
    return (
      <main className="min-h-screen bg-[#f7f7f5] px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-sm rounded-[2rem] border border-slate-200 bg-white p-5 shadow-2xl">
          <div className="mb-4 rounded-2xl bg-slate-100 p-4 text-right font-mono text-4xl">0</div>
          <div className="grid grid-cols-4 gap-3">
            {["C", "±", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "=", "⌫"].map((key) => (
              <button
                className="aspect-square rounded-2xl bg-slate-100 text-xl font-semibold transition hover:bg-slate-200"
                key={key}
                onClick={() => {
                  hiddenTapRef.current += 1;
                  if (hiddenTapRef.current >= 7) {
                    hiddenTapRef.current = 0;
                    setFakeMode(false);
                  }
                }}
                type="button"
              >
                {key}
              </button>
            ))}
          </div>
          <p className="mt-4 text-center text-xs text-slate-400">Calculator</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,#fee2e2,transparent_34rem),linear-gradient(135deg,#f8fafc,#e0f2fe_55%,#fdf2f8)] px-4 py-6 text-slate-950 sm:px-6 lg:px-8">
      {cancelWindow ? (
        <div className="fixed inset-x-4 top-4 z-50 mx-auto max-w-xl rounded-3xl border border-amber-200 bg-white p-4 shadow-2xl shadow-amber-200/60">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-600">System reminder</p>
              <h2 className="text-lg font-bold text-slate-950">Calendar sync in {cancelWindow.remaining}s</h2>
              <p className="text-sm text-slate-600">Disguised cancel window active. No alert has been sent yet.</p>
            </div>
            <button
              className="rounded-2xl bg-slate-950 px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-slate-800"
              onClick={() => {
                setCancelWindow(null);
                setMessage("Trigger canceled before any SOS delivery was sent.");
              }}
              type="button"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="overflow-hidden rounded-[2rem] border border-white/70 bg-slate-950 text-white shadow-2xl shadow-slate-300">
          <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.1fr_0.9fr] lg:p-10">
            <div>
              <div className="flex flex-wrap gap-2">
                <Pill className="bg-white/10 text-white ring-white/15">Phase 1 MVP</Pill>
                <Pill className="bg-rose-400/20 text-rose-100 ring-rose-300/30">10s cancel window required</Pill>
                <Pill className="bg-cyan-400/20 text-cyan-100 ring-cyan-300/30">PostgreSQL alert log</Pill>
              </div>
              <h1 className="mt-6 max-w-3xl text-4xl font-black tracking-tight sm:text-6xl">Silent SOS+</h1>
              <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-300">
                A discreet emergency-response MVP that models trusted-contact setup, shake/manual triggering,
                a hard false-alarm cancel window, Level 1 delivery logging, and acknowledgement links.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  className="rounded-2xl bg-rose-500 px-6 py-4 text-sm font-black uppercase tracking-wide text-white shadow-xl shadow-rose-950/30 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:bg-slate-500"
                  disabled={triggering || Boolean(cancelWindow)}
                  onClick={() => startCancelWindow("manual_button")}
                  type="button"
                >
                  Manual SOS fallback
                </button>
                <button
                  className={`rounded-2xl px-6 py-4 text-sm font-black uppercase tracking-wide shadow-xl transition ${armedTone}`}
                  disabled={busy}
                  onClick={() => updateSettings({ armed: !data.settings.armed })}
                  type="button"
                >
                  {data.settings.armed ? "Armed" : "Disarmed"}
                </button>
                <button
                  className="rounded-2xl bg-white/10 px-6 py-4 text-sm font-bold text-white ring-1 ring-white/20 transition hover:bg-white/15"
                  onClick={() => setFakeMode(true)}
                  type="button"
                >
                  Fake screen mode
                </button>
              </div>
            </div>
            <div className="rounded-[1.75rem] bg-white/10 p-5 ring-1 ring-white/15">
              <p className="text-sm font-semibold text-slate-300">MVP readiness</p>
              <div className="mt-4 flex items-end gap-3">
                <span className="text-6xl font-black">{dashboardHealth}%</span>
                <span className="pb-2 text-sm text-slate-300">ready</span>
              </div>
              <div className="mt-5 h-3 rounded-full bg-white/10">
                <div className="h-3 rounded-full bg-gradient-to-r from-rose-400 to-emerald-300" style={{ width: `${dashboardHealth}%` }} />
              </div>
              <dl className="mt-6 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-2xl bg-white/10 p-4">
                  <dt className="text-slate-400">Contacts</dt>
                  <dd className="text-2xl font-black">{data.contacts.length}/5</dd>
                </div>
                <div className="rounded-2xl bg-white/10 p-4">
                  <dt className="text-slate-400">Shake hits</dt>
                  <dd className="text-2xl font-black">{shakeCount}/3</dd>
                </div>
                <div className="rounded-2xl bg-white/10 p-4">
                  <dt className="text-slate-400">Last alert</dt>
                  <dd className="truncate text-base font-bold">{lastAlert ? formatDate(lastAlert.sentAt) : "None"}</dd>
                </div>
                <div className="rounded-2xl bg-white/10 p-4">
                  <dt className="text-slate-400">Retention</dt>
                  <dd className="text-2xl font-black">{data.settings.retentionDays}d</dd>
                </div>
              </dl>
            </div>
          </div>
        </header>

        {(message || error || triggering) && (
          <div className={`rounded-3xl border p-4 text-sm font-semibold shadow-lg ${error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            {error ?? (triggering ? "Preparing SOS delivery..." : message)}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="flex flex-col gap-6">
            <Card>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-bold uppercase tracking-[0.2em] text-rose-500">Onboarding</p>
                  <h2 className="mt-2 text-2xl font-black">Trusted contacts</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Add 2–5 contacts. The backend creates one acknowledgement token per delivery.</p>
                </div>
                <Pill className={contactsReady ? "bg-emerald-100 text-emerald-800 ring-emerald-200" : "bg-amber-100 text-amber-800 ring-amber-200"}>
                  {contactsReady ? "Ready" : "Need 2"}
                </Pill>
              </div>

              <form className="mt-5 grid gap-3" onSubmit={addContact}>
                <input
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none ring-rose-200 transition focus:ring-4 disabled:bg-slate-100"
                  disabled={busy || maxContactsReached}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Name"
                  required
                  value={form.name}
                />
                <input
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none ring-rose-200 transition focus:ring-4 disabled:bg-slate-100"
                  disabled={busy || maxContactsReached}
                  onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
                  placeholder="Phone number"
                  required
                  value={form.phone}
                />
                <input
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none ring-rose-200 transition focus:ring-4 disabled:bg-slate-100"
                  disabled={busy || maxContactsReached}
                  onChange={(event) => setForm((current) => ({ ...current, relationship: event.target.value }))}
                  placeholder="Relationship, role, or team"
                  value={form.relationship}
                />
                <button
                  className="rounded-2xl bg-slate-950 px-5 py-3 text-sm font-black text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
                  disabled={busy || maxContactsReached}
                  type="submit"
                >
                  {maxContactsReached ? "5 contact limit reached" : "Add trusted contact"}
                </button>
              </form>

              <div className="mt-5 space-y-3">
                {data.contacts.length === 0 ? (
                  <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">No contacts yet. Add at least two before testing the SOS trigger.</p>
                ) : null}
                {data.contacts.map((contact) => (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-4" key={contact.id}>
                    <div>
                      <p className="font-bold text-slate-950">{contact.name}</p>
                      <p className="text-sm text-slate-600">{contact.phone} · {contact.relationship}</p>
                    </div>
                    <button className="text-sm font-bold text-rose-600 hover:text-rose-700" onClick={() => removeContact(contact.id)} type="button">
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-cyan-600">Permissions</p>
              <h2 className="mt-2 text-2xl font-black">Phase 1 setup checks</h2>
              <div className="mt-5 grid gap-3">
                {[
                  ["location", "Foreground location", requestLocation],
                  ["notifications", "Notifications", requestNotifications],
                  ["motion", "Motion / accelerometer", requestMotion],
                  ["cameraMic", "Camera + microphone preview", requestCameraMic],
                ].map(([key, label, action]) => (
                  <button
                    className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-4 text-left transition hover:bg-slate-100"
                    key={key as string}
                    onClick={action as () => void}
                    type="button"
                  >
                    <span className="font-semibold">{label as string}</span>
                    <Pill className="bg-white text-slate-700 ring-slate-200">{permissionState[key as string]}</Pill>
                  </button>
                ))}
                {[
                  ["backgroundLocation", "Background location service"],
                  ["sms", "SMS send permission"],
                  ["contacts", "Contacts provider permission"],
                ].map(([key, label]) => (
                  <div className="flex items-center justify-between rounded-2xl border border-dashed border-slate-200 bg-white p-4" key={key}>
                    <span className="font-semibold">{label}</span>
                    <Pill className="bg-indigo-50 text-indigo-700 ring-indigo-100">{permissionState[key]}</Pill>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs leading-5 text-slate-500">
                Browser permission checks model the native Android flow. A production Android build must request foreground/background location, SMS,
                contacts, notifications, camera, and microphone through Android permission APIs and foreground services.
              </p>
            </Card>
          </div>

          <div className="flex flex-col gap-6">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-600">Activation</p>
                  <h2 className="mt-2 text-2xl font-black">Shake-to-trigger detector</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                    Uses DeviceMotion as a web stand-in for Android SensorManager. The detector calculates delta velocity and requires 3 hard shakes within 2 seconds before showing the required cancel window.
                  </p>
                </div>
                <button
                  className={`rounded-2xl px-5 py-3 text-sm font-black transition ${data.settings.shakeEnabled ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-800"}`}
                  disabled={busy}
                  onClick={() => updateSettings({ shakeEnabled: !data.settings.shakeEnabled })}
                  type="button"
                >
                  Shake {data.settings.shakeEnabled ? "on" : "off"}
                </button>
              </div>
              <div className="mt-6 grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl bg-slate-50 p-5">
                  <p className="text-sm text-slate-500">Pattern</p>
                  <p className="mt-2 text-2xl font-black">3 shakes</p>
                  <p className="text-xs text-slate-500">within 2 seconds</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-5">
                  <p className="text-sm text-slate-500">Threshold</p>
                  <p className="mt-2 text-2xl font-black">Δv</p>
                  <p className="text-xs text-slate-500">filters walking/running noise</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-5">
                  <p className="text-sm text-slate-500">Cancel</p>
                  <p className="mt-2 text-2xl font-black">10s</p>
                  <p className="text-xs text-slate-500">before any delivery</p>
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold uppercase tracking-[0.2em] text-slate-500">Status screen</p>
                  <h2 className="mt-2 text-2xl font-black">Last alert and delivery log</h2>
                </div>
                <button className="rounded-2xl bg-white px-4 py-2 text-sm font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" onClick={refresh} type="button">
                  Refresh
                </button>
              </div>

              {lastAlert ? (
                <div className="mt-5 rounded-3xl border border-slate-100 bg-slate-50 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm text-slate-500">Last sent</p>
                      <p className="mt-1 text-lg font-black">{formatDate(lastAlert.sentAt)}</p>
                      <p className="mt-1 text-sm text-slate-600">Trigger: {lastAlert.triggerSource.replaceAll("_", " ")}</p>
                    </div>
                    <Pill className={statusTone(lastAlert.status)}>{lastAlert.status.replaceAll("_", " ")}</Pill>
                  </div>
                  {lastAlert.mapsUrl ? (
                    <a className="mt-4 inline-flex rounded-2xl bg-slate-950 px-4 py-3 text-sm font-bold text-white" href={lastAlert.mapsUrl} rel="noreferrer" target="_blank">
                      Open Google Maps location
                    </a>
                  ) : (
                    <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">Location was unavailable; SMS copy would still include incident timestamp and instructions.</p>
                  )}
                  <div className="mt-5 space-y-3">
                    {lastAlert.deliveries.map((delivery) => (
                      <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-100" key={delivery.id}>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-bold">{delivery.contactName ?? "Trusted contact"}</p>
                            <p className="text-sm text-slate-500">{delivery.channel} · {delivery.contactPhone}</p>
                          </div>
                          <Pill className={delivery.acknowledgedAt ? "bg-emerald-100 text-emerald-800 ring-emerald-200" : "bg-amber-100 text-amber-800 ring-amber-200"}>
                            {delivery.acknowledgedAt ? "acknowledged" : delivery.status.replaceAll("_", " ")}
                          </Pill>
                        </div>
                        <a className="mt-3 inline-flex break-all text-xs font-semibold text-cyan-700 hover:text-cyan-900" href={delivery.ackUrl} target="_blank" rel="noreferrer">
                          Demo acknowledgement link: {delivery.ackUrl}
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="mt-5 rounded-3xl bg-slate-50 p-5 text-sm text-slate-600">No SOS alerts have been sent yet.</p>
              )}
            </Card>

            <Card>
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-purple-600">Safety & privacy</p>
              <h2 className="mt-2 text-2xl font-black">Non-negotiables built into the design</h2>
              <div className="mt-5 grid gap-3 text-sm leading-6 text-slate-700 sm:grid-cols-2">
                <div className="rounded-2xl bg-purple-50 p-4">TLS/HTTPS transport is assumed for all backend links; production media/location storage should use encryption at rest.</div>
                <div className="rounded-2xl bg-purple-50 p-4">Retention is configurable and defaults to {data.settings.retentionDays} days for captured incident data.</div>
                <div className="rounded-2xl bg-purple-50 p-4">No hidden camera/mic capture is attempted; Android requires foreground-service disclosure.</div>
                <div className="rounded-2xl bg-purple-50 p-4">The user-visible log records every alert and simulated delivery acknowledgement.</div>
              </div>
            </Card>

            <Card>
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-slate-500">Next phases</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-100 p-4">
                  <h3 className="font-black">Phase 2</h3>
                  <p className="mt-2 text-sm text-slate-600">Escalation timers, live location foreground service, volunteer radius alerts, one-tap emergency dial prompt.</p>
                </div>
                <div className="rounded-2xl border border-slate-100 p-4">
                  <h3 className="font-black">Phase 3</h3>
                  <p className="mt-2 text-sm text-slate-600">Power toggle detection, offline wake-word SDK, and safer lock-screen alternatives.</p>
                </div>
                <div className="rounded-2xl border border-slate-100 p-4">
                  <h3 className="font-black">Phase 4</h3>
                  <p className="mt-2 text-sm text-slate-600">Danger score, safe path mode, verified guardian network, and accountability controls.</p>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </main>
  );
}
