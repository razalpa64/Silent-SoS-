import { getDashboardData, serializeDashboardData, updateSettings } from "@/lib/sos-store";

export const dynamic = "force-dynamic";

function jsonError(error: unknown, status = 400) {
  return Response.json(
    { ok: false, error: error instanceof Error ? error.message : "Unexpected request error." },
    { status },
  );
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as {
      armed?: unknown;
      shakeEnabled?: unknown;
      retentionDays?: unknown;
      regionRecordingEnabled?: unknown;
    };

    await updateSettings(body);

    const origin = new URL(request.url).origin;
    const data = await getDashboardData();
    return Response.json({ ok: true, data: serializeDashboardData(data, origin) });
  } catch (error) {
    return jsonError(error);
  }
}
