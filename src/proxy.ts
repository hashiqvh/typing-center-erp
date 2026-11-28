import { NextRequest, NextResponse } from "next/server";
import { isPlatformHost, lookupDomain, requestHostname } from "./lib/domains";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Only local/Docker callers can reach these paths through the deployment proxy.
  if (path === "/api/internal/domain-allowed" || path === "/api/health")
    return NextResponse.next();
  try {
    const host = requestHostname(request.headers.get("host"));
    if (isPlatformHost(host)) return NextResponse.next();
    const domain = await lookupDomain(host);
    if (!domain)
      return new NextResponse("Domain is not connected.", { status: 421 });
    if (
      path === "/platform" ||
      path.startsWith("/platform/") ||
      path === "/mfa"
    )
      return new NextResponse(
        "Use the main platform domain for administration.",
        { status: 403 },
      );
    const tenantPath = path.match(/^\/t\/([^/]+)/);
    if (tenantPath && tenantPath[1] !== domain.tenantId)
      return new NextResponse(
        "This business is not available on this domain.",
        { status: 403 },
      );
    return NextResponse.next();
  } catch {
    return new NextResponse("Domain is unavailable.", { status: 421 });
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
