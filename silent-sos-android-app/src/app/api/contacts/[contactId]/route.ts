import {
  deactivateTrustedContact,
  getDashboardData,
  serializeDashboardData,
} from "@/lib/sos-store";

export const dynamic = "force-dynamic";

function jsonError(error: unknown, status = 400) {
  return Response.json(
    { ok: false, error: error instanceof Error ? error.message : "Unexpected request error." },
    { status },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ contactId: string }> },
) {
  try {
    const { contactId } = await context.params;
    await deactivateTrustedContact(contactId);

    const origin = new URL(request.url).origin;
    const data = await getDashboardData();
    return Response.json({ ok: true, data: serializeDashboardData(data, origin) });
  } catch (error) {
    return jsonError(error);
  }
}
