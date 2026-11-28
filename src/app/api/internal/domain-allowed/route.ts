import { lookupDomain, normalizeDomain } from "@/lib/domains";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const host = normalizeDomain(
      new URL(request.url).searchParams.get("domain") ?? "",
    );
    const domain = await lookupDomain(host);
    return new Response(null, {
      status: domain ? 204 : 403,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 403 });
  }
}
