import { headers } from "next/headers";
import { isPlatformHost, lookupDomain, requestHostname } from "./domains";

export async function requestDomain() {
  const host = requestHostname((await headers()).get("host"));
  if (isPlatformHost(host)) return null;
  const domain = await lookupDomain(host);
  if (!domain)
    throw new Error("This domain is not connected to an active typing center.");
  return domain;
}
