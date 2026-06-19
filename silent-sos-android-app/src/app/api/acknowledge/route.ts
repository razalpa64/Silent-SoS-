import { acknowledgeByToken } from "@/lib/sos-store";

export const dynamic = "force-dynamic";

function iso(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token : "";

  if (!token) {
    return Response.json({ ok: false, error: "Acknowledgement token is required." }, { status: 400 });
  }

  const detail = await acknowledgeByToken(token);

  if (!detail) {
    return Response.json({ ok: false, error: "Alert acknowledgement link is invalid." }, { status: 404 });
  }

  return Response.json({
    ok: true,
    data: {
      ...detail,
      deliveryAcknowledgedAt: iso(detail.deliveryAcknowledgedAt),
      alertSentAt: iso(detail.alertSentAt),
      alertAcknowledgedAt: iso(detail.alertAcknowledgedAt),
    },
  });
}
