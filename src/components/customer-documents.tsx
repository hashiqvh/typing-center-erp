import { randomUUID } from "node:crypto";
import type { CustomerDocument } from "@prisma/client";
import { operate } from "@/app/operations-actions";
import { today } from "@/lib/finance-ledger";
import { Form } from "./form";
import { Panel, Field, Hidden, Badge } from "./ui";
export function CustomerDocuments({
  tenantId,
  customerId,
  company,
  documents,
  assets,
  editable,
}: {
  tenantId: string;
  customerId: string;
  company: boolean;
  documents: CustomerDocument[];
  assets: { id: string; name: string }[];
  editable: boolean;
}) {
  const kinds = company
    ? ["trade_license", "establishment_card", "other"]
    : ["passport", "emirates_id", "visa", "other"];
  const entry = (doc?: CustomerDocument) => (
    <Form
      action={operate}
      label={doc ? "Update document details" : "Save document details"}
    >
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="op" value="customer.document" />
      <Hidden name="requestKey" value={randomUUID()} />
      <Hidden name="customerId" value={customerId} />
      {doc && <Hidden name="id" value={doc.id} />}
      <label className="field">
        Document type
        <select aria-label="Document type" name="kind" defaultValue={doc?.kind}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {k.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      <Field name="number" label="Document number" value={doc?.number} />
      <label className="field">
        Visa type (for visa documents)
        <select
          aria-label="Visa type"
          name="visaType"
          defaultValue={doc?.visaType || "visit"}
        >
          <option value="visit">Visit visa</option>
          <option value="employment">Employment visa</option>
          <option value="residence">Residence visa</option>
          <option value="other">Other</option>
        </select>
      </label>
      <Field
        name="issuingCountry"
        label="Issuing country / authority"
        required={false}
        value={doc?.issuingCountry}
      />
      <Field
        name="issuedOn"
        label="Issue date"
        type="date"
        required={false}
        value={doc?.issuedOn ?? ""}
      />
      <Field
        name="expiresOn"
        label="Document expires on"
        type="date"
        required={false}
        value={doc?.expiresOn ?? ""}
      />
      <Field
        name="notes"
        label="Document notes"
        required={false}
        value={doc?.notes}
      />
      <label className="field">
        Attached file (optional)
        <select
          aria-label="Attached file"
          name="assetId"
          defaultValue={doc?.assetId ?? ""}
        >
          <option value="">None</option>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" name="confirmDuplicate" />I reviewed matching
        identity numbers and confirm this belongs to this customer.
      </label>
    </Form>
  );
  return (
    <Panel
      title={
        company
          ? "Company document details"
          : "Passport, Emirates ID & visa details"
      }
      description="Emirates ID is optional. Each document has its own issue and expiry dates. Add renewed documents separately to retain history."
    >
      {documents.map((doc) => (
        <div className="finance-record" key={doc.id}>
          <h3>
            {doc.kind.replaceAll("_", " ")}{" "}
            {doc.visaType && `· ${doc.visaType}`}
          </h3>
          <p>
            {doc.number} · {doc.issuingCountry}
          </p>
          <p>
            Issued {doc.issuedOn ?? "—"} · Expires {doc.expiresOn ?? "—"}{" "}
            {doc.expiresOn && doc.expiresOn < today() && (
              <Badge tone="red">Expired</Badge>
            )}
          </p>
          <p>{doc.notes}</p>
          {doc.assetId && assets.some((a) => a.id === doc.assetId) && (
            <a href={`/t/${tenantId}/files/${doc.assetId}`}>
              Download attached document
            </a>
          )}
          {editable && (
            <details>
              <summary>Edit details</summary>
              {entry(doc)}
            </details>
          )}
        </div>
      ))}
      {editable && (
        <>
          <h3>Add document</h3>
          {entry()}
        </>
      )}
    </Panel>
  );
}
