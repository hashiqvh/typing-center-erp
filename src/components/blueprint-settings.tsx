import { randomUUID } from "node:crypto";
import { tenantAccess, requireUser } from "@/lib/auth";
import { branchWhere } from "@/lib/operation-access";
import { workspaceLinks } from "@/lib/navigation";
import { defaultWorkflow } from "@/lib/blueprint-operations";
import { catalogLines } from "@/lib/catalog-lines";
import type { PackageItem } from "@/lib/service-packages";
import { operate } from "@/app/operations-actions";
import { Shell, Heading, Panel, Field, Hidden, money } from "./ui";
import { Form } from "./form";
export async function BlueprintSettings({
  tenantId,
  section,
}: {
  tenantId: string;
  section: string;
}) {
  const workflow = section === "application-workflows";
  const user = await requireUser();
  const data = await tenantAccess(
    tenantId,
    workflow ? "settings.manage" : "services.manage",
    false,
    async (tx, ctx) => ({
      ctx,
      services: await tx.service.findMany({
        where: { tenantId, active: true },
        orderBy: { name: "asc" },
      }),
      prices: await tx.servicePrice.findMany({
        where: { tenantId, ...branchWhere(ctx) },
      }),
      workflows: await tx.applicationWorkflow.findMany({ where: { tenantId } }),
      branches: await tx.branch.findMany({
        where: {
          tenantId,
          active: true,
          ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
        },
      }),
    }),
  );
  return (
    <Shell
      name={data.ctx.tenant.name}
      user={user.name}
      appearance={user.appearance}
      color={data.ctx.tenant.color}
      section={section}
      links={workspaceLinks(tenantId, data.ctx.role)}
    >
      <Heading
        eyebrow="Management"
        title={workflow ? "Application workflows" : "Branch pricing"}
      />
      <Panel
        title={workflow ? "Service workflows" : "Service charges"}
        description={
          workflow
            ? "One status per line. New jobs include these alongside the standard job statuses. Existing jobs retain their saved workflow."
            : "Government fees remain in the location catalogue. Branch overrides apply only to service charges; without an override the catalogue price is used."
        }
      >
        {data.services.map((s) => (
          <details key={s.id} className="panel">
            <summary>
              {s.name} {s.location && `· ${s.location}`}
            </summary>
            {workflow ? (
              <Form action={operate} label="Save workflow">
                <Hidden name="op" value="workflow.save" />
                <Hidden name="tenantId" value={tenantId} />
                <Hidden name="requestKey" value={randomUUID()} />
                <Hidden name="serviceId" value={s.id} />
                <label className="field">
                  Statuses
                  <textarea
                    name="statuses"
                    rows={8}
                    required
                    defaultValue={(
                      data.workflows.find((w) => w.serviceId === s.id)
                        ?.statuses ?? defaultWorkflow
                    ).join("\n")}
                  />
                </label>
              </Form>
            ) : (
              catalogLines({
                ...s,
                governmentFee: s.governmentFee.toString(),
                serviceFee: s.serviceFee.toString(),
                otherFee: s.otherFee.toString(),
                packageItems: s.packageItems as PackageItem[],
              })
                .filter((l) => l.category === "service")
                .map((l) => (
                  <Form
                    key={l.component}
                    action={operate}
                    className="grid-form"
                    label="Save branch charge"
                  >
                    <Hidden name="op" value="service.price" />
                    <Hidden name="tenantId" value={tenantId} />
                    <Hidden name="requestKey" value={randomUUID()} />
                    <Hidden name="serviceId" value={s.id} />
                    <Hidden name="component" value={l.component!} />
                    <p className="full">
                      {l.description} · Default {money(Number(l.unitPrice))}
                    </p>
                    <label className="field">
                      Branch
                      <select name="branchId" required>
                        {data.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Field
                      label="Service charge including VAT (AED)"
                      name="amount"
                      value={l.unitPrice}
                    />
                    <p className="full muted">
                      {data.prices
                        .filter(
                          (p) =>
                            p.serviceId === s.id && p.component === l.component,
                        )
                        .map(
                          (p) =>
                            `${data.branches.find((b) => b.id === p.branchId)?.name}: ${money(Number(p.amount))}`,
                        )
                        .join(" · ") || "No branch overrides"}
                    </p>
                  </Form>
                ))
            )}
          </details>
        ))}
      </Panel>
    </Shell>
  );
}
