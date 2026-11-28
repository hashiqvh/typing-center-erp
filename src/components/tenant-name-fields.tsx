"use client";

import { useState } from "react";

function slugFromName(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export function TenantNameFields() {
  const [name, setName] = useState("");
  const [customSlug, setCustomSlug] = useState<string | null>(null);

  return (
    <>
      <label className="field">
        Business name
        <input
          name="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="field">
        Workspace slug
        <input
          name="slug"
          required
          maxLength={60}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="tenant-slug-help"
          value={customSlug ?? slugFromName(name)}
          onChange={(event) => setCustomSlug(event.target.value)}
        />
        <small id="tenant-slug-help" className="muted">
          Generated from the business name. You can edit it using lowercase
          letters, numbers and hyphens.
        </small>
      </label>
    </>
  );
}
