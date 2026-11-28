import { Trash2 } from "lucide-react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireUser, tenantAccess } from "@/lib/auth";
import { can, writable } from "@/lib/permissions";
import { workspaceLinks } from "@/lib/navigation";
import { categoryOptions } from "@/lib/service-categories";
import { operate } from "@/app/operations-actions";
import { Shell, Heading, Hidden } from "./ui";
import { Form } from "./form";
import { CategoryFields } from "./category-fields";
import { LocationFields } from "./location-fields";

export async function ServiceSettingsPage({
  tenantId,
  section,
}: {
  tenantId: string;
  section: string;
}) {
  const user = await requireUser();
  const data = await tenantAccess(
    tenantId,
    "services.manage",
    false,
    async (tx, ctx) => ({
      ctx,
      categories: await tx.serviceCategory.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
      }),
      locations: await tx.serviceLocation.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
      }),
    }),
  );
  const { ctx } = data,
    t = ctx.tenant,
    editable = writable(t);
  const categories = categoryOptions(data.categories);
  const fields = (op: string) => (
    <>
      <Hidden name="op" value={op} />
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="requestKey" value={randomUUID()} />
    </>
  );
  return (
    <Shell
      name={t.name}
      user={user.name}
      appearance={user.appearance}
      color={t.color}
      logo={t.logo ? `/t/${tenantId}/logo` : undefined}
      section={section}
      links={workspaceLinks(tenantId, ctx.role)}
    >
      <Heading
        eyebrow="SERVICE SETUP"
        title={
          section === "service-categories"
            ? "Service categories"
            : "Service locations"
        }
      >
        <Link className="secondary" href={`/t/${tenantId}/services`}>
          Back to services
        </Link>
      </Heading>
      {!editable && (
        <p className="notice warning">
          Your subscription has expired. This workspace is read-only.
        </p>
      )}
      {section === "service-locations" && (
        <section id="service-locations" className="panel">
          <div className="panel-head">
            <h2>Locations</h2>
            <p>Add the emirates, cities or jurisdictions you serve.</p>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {data.locations.map((location) => (
                  <tr key={location.id}>
                    <td>{location.name}</td>
                  </tr>
                ))}
                {!data.locations.length && (
                  <tr>
                    <td>No locations yet. Add your first location below.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Form
            resetFieldsOnSuccess
            showResultLink={false}
            action={operate}
            disabled={!editable || !can(ctx.role, "services.manage")}
            className="grid-form catalog-settings-form"
            label="Save location"
          >
            {fields("service.location.save")}
            <LocationFields locations={data.locations} />
          </Form>
        </section>
      )}
      {section === "service-categories" && (
        <section id="service-categories" className="panel">
          <div className="panel-head">
            <h2>Categories</h2>
            <p>
              Organize services into categories and subcategories, such as Visa
              / Employment / Inside UAE.
            </p>
          </div>
          {categories.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Parent category</th>
                    {can(ctx.role, "services.manage") && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.id}>
                      <td>{c.label}</td>
                      <td>
                        {categories.find((p) => p.id === c.parentId)?.label ??
                          "Top level"}
                      </td>
                      {can(ctx.role, "services.manage") && (
                        <td>
                          <Form
                            action={operate}
                            label="Delete"
                            buttonIcon={<Trash2 size={16} aria-hidden="true" />}
                            variant="secondary"
                            disabled={!editable}
                            showResultLink={false}
                            className="row-action-form delete-icon-form"
                            confirmMessage={`Delete “${c.label}”? This cannot be undone.`}
                          >
                            {fields("service.category.delete")}
                            <Hidden name="id" value={c.id} />
                          </Form>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Form
            resetFieldsOnSuccess
            showResultLink={false}
            action={operate}
            disabled={!editable || !can(ctx.role, "services.manage")}
            className="grid-form catalog-settings-form"
            label="Save category"
          >
            {fields("service.category.save")}
            <CategoryFields
              key={JSON.stringify(data.categories)}
              categories={data.categories}
            />
          </Form>
        </section>
      )}
    </Shell>
  );
}
