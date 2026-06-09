import { NextResponse } from "next/server";
import { requireAuth, serverError } from "@/lib/api-helpers";
import { getAnalytics } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;
    const data = await getAnalytics(authed.user.id);
    return NextResponse.json(data);
  } catch (e) {
    return serverError(e);
  }
}
