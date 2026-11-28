import type { TenantDomain } from "@prisma/client";
import { manageDomain } from "@/app/domain-actions";
import { platformHostname } from "@/lib/domains";
import { Form } from "./form";
import { Field, Hidden, Badge, dates } from "./ui";

export function DomainSettings({
  tenantId,
  domain,
}: {
  tenantId: string;
  domain: TenantDomain | null;
}) {
  const active = !!domain?.verifiedUntil && domain.verifiedUntil > new Date();
  return (
    <section aria-label="Custom domain" className="tenant-domain-settings">
      <h3>Custom domain</h3>
      <p className="muted">
        Let this typing center sign in using its own domain. The main ERP login
        stays available.
      </p>
      <Form
        action={manageDomain}
        label="Save domain"
        className="grid-form"
        key={domain?.hostname ?? "new-domain"}
      >
        <Hidden name="tenantId" value={tenantId} />
        <Hidden name="operation" value="save" />
        <Field
          label="Domain name"
          name="hostname"
          value={domain?.hostname ?? ""}
        />
      </Form>
      {domain && (
        <>
          <p>
            <strong>{domain.hostname}</strong>{" "}
            <Badge tone={active ? "green" : "amber"}>
              {active ? "DNS verified" : "Pending verification"}
            </Badge>
          </p>
          <p className="muted">
            Add both records in your domain provider’s DNS settings. Keep the
            TXT record for automatic rechecks. Use DNS-only routing, without a
            proxy.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>DNS name</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>TXT</td>
                  <td>
                    <code>_counter-verify.{domain.hostname}</code>
                  </td>
                  <td>
                    <code className="domain-record-value">
                      counter-verification={domain.verificationToken}
                    </code>
                  </td>
                </tr>
                <tr>
                  <td>CNAME</td>
                  <td>
                    <code>{domain.hostname}</code>
                  </td>
                  <td>
                    <code>{platformHostname()}</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted">
            For a root domain, use an A record to{" "}
            <code>
              {process.env.CUSTOM_DOMAIN_IPV4 || "the production server IP"}
            </code>{" "}
            instead of CNAME. Remove conflicting A/AAAA records. Some providers
            expect only the relative DNS name (for example, “erp” and
            “_counter-verify.erp”).
          </p>
          {domain.lastCheckedAt && (
            <p className="muted">Last checked: {dates(domain.lastCheckedAt)}</p>
          )}
          {domain.lastError && (
            <p className="notice error">{domain.lastError}</p>
          )}
          <Form action={manageDomain} label="Verify connection">
            <Hidden name="tenantId" value={tenantId} />
            <Hidden name="operation" value="verify" />
          </Form>
          {active && (
            <p>
              <a
                href={`https://${domain.hostname}/login`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open secure tenant login ↗
              </a>
            </p>
          )}
          <Form
            action={manageDomain}
            label="Disconnect domain"
            variant="secondary"
            confirmMessage="Disconnect this domain? Staff can still use the main ERP login."
          >
            <Hidden name="tenantId" value={tenantId} />
            <Hidden name="operation" value="disconnect" />
          </Form>
        </>
      )}
    </section>
  );
}
