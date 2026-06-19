import {
  getDashboardData,
  serializeDashboardData,
  triggerLevelOneAlert,
} from "@/lib/sos-store";

export const dynamic = "force-dynamic";

function jsonError(error: unknown, status = 400) {
  return Response.json(
    { ok: false, error: error instanceof Error ? error.message : "Unexpected request error." },
    { status },
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      triggerSource?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      accuracy?: unknown;
    };

    await triggerLevelOneAlert(body);

    const origin = new URL(request.url).origin;
    const data = await getDashboardData();
    return Response.json({ ok: true, data: serializeDashboardData(data, origin) }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
