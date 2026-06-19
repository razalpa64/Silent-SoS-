import AcknowledgeAlert from "@/components/acknowledge-alert";
import { getAcknowledgementDetails } from "@/lib/sos-store";

export const dynamic = "force-dynamic";

function iso(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

export default async function AcknowledgementPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const detail = await getAcknowledgementDetails(token);

  if (!detail) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-950 px-4 text-white">
        <section className="max-w-lg rounded-3xl bg-white/10 p-8 text-center ring-1 ring-white/15">
          <p className="text-sm font-black uppercase tracking-[0.2em] text-rose-300">Silent SOS+</p>
          <h1 className="mt-3 text-3xl font-black">Invalid acknowledgement link</h1>
          <p className="mt-4 text-slate-300">This token was not found. Ask the user or coordinator to resend the latest SOS link.</p>
        </section>
      </main>
    );
  }

  return (
    <AcknowledgeAlert
      detail={{
        ...detail,
        deliveryAcknowledgedAt: iso(detail.deliveryAcknowledgedAt),
        alertSentAt: iso(detail.alertSentAt),
        alertAcknowledgedAt: iso(detail.alertAcknowledgedAt),
      }}
      token={token}
    />
  );
}
