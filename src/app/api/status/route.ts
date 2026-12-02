import { NextResponse } from "next/server";
import { publicIntegrationStatus } from "@/lib/integrations";

export async function GET() {
  return NextResponse.json({
    ...publicIntegrationStatus(),
    demoCatalog: process.env.SEED_DEMO_DATA === "true",
  });
}
