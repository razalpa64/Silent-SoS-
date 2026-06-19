import SilentSosDashboard from "@/components/silent-sos-dashboard";
import { getDashboardData, serializeDashboardData } from "@/lib/sos-store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const dashboardData = await getDashboardData();

  return <SilentSosDashboard initialData={serializeDashboardData(dashboardData)} />;
}
