"use client";
import { useState } from "react";
import { categoryOptions, type CategoryNode } from "@/lib/service-categories";
export function CategoryFields({ categories }: { categories: CategoryNode[] }) {
  const options = categoryOptions(categories);
  const [id, setId] = useState(""),
    [name, setName] = useState(""),
    [parent, setParent] = useState("");
  return (
    <>
      <label className="field full">
        Category to edit
        <select
          aria-label="Category to edit"
          value={id}
          onChange={(e) => {
            const c = options.find((c) => c.id === e.target.value);
            setId(c?.id ?? "");
            setName(c?.name ?? "");
            setParent(c?.parentId ?? "");
          }}
        >
          <option value="">Create a new category</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="id" value={id} />
      <label className="field">
        Category name
        <input
          name="name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="field">
        Parent category
        <select
          aria-label="Parent category"
          name="parentId"
          value={parent}
          onChange={(e) => setParent(e.target.value)}
        >
          <option value="">None — top-level category</option>
          {options
            .filter((c) => c.id !== id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}
