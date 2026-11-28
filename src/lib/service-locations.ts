export function serviceLabel(service: { name: string; location?: string }) {
  return service.location
    ? `${service.name} (${service.location})`
    : service.name;
}
