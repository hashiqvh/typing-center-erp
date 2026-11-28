"use client";
import { useId, useState, type ReactNode } from "react";
import { Menu, ChevronDown } from "lucide-react";
export function Navigation({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false),
    id = useId();
  return (
    <div className="sidebar-navigation" data-open={open}>
      <button
        className="navigation-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Menu size={17} aria-hidden="true" /> Navigation{" "}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <nav id={id} aria-label="Main navigation" onClick={() => setOpen(false)}>
        {children}
      </nav>
    </div>
  );
}
