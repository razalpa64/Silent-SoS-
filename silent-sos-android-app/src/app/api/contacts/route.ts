import {
  createTrustedContact,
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

export async function GET(request: Request) {
  try {
    const origin = new URL(request.url).origin;
    const data = await getDashboardData();
    return Response.json({ ok: true, data: serializeDashboardData(data, origin) });
  } catch (error) {
    return jsonError(error, 500);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      name?: unknown;
      phone?: unknown;
      relationship?: unknown;
    };

    await createTrustedContact(body);

    const origin = new URL(request.url).origin;
    const data = await getDashboardData();
    return Response.json({ ok: true, data: serializeDashboardData(data, origin) }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
