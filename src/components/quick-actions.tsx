"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BulkEntryDialog } from "./bulk-entry-dialog";

const uaeToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export function QuickActions({
  tenantId,
  sessionKey,
  canInvoice,
  canQuote,
}: {
  tenantId: string;
  sessionKey: string;
  canInvoice: boolean;
  canQuote: boolean;
}) {
  const storageKey = `bulk-entry:${tenantId}:${sessionKey}`;
  const [bulk, setBulk] = useState(false);
  const [bulkDate, setBulkDate] = useState(uaeToday());
  const [loaded, setLoaded] = useState(false);
  const [showEnableDialog, setShowEnableDialog] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || "{}") as {
        enabled?: boolean;
        date?: string;
      };
      if (
        saved.enabled &&
        typeof saved.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(saved.date)
      ) {
        setBulk(true);
        setBulkDate(saved.date);
      }
    } catch {}
    setLoaded(true);
  }, [storageKey]);

  function persist(enabled: boolean, date: string) {
    setBulk(enabled);
    setBulkDate(date);
    try {
      if (enabled) {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ enabled: true, date }),
        );
      } else {
        sessionStorage.removeItem(storageKey);
      }
    } catch {}
  }

  function handleBulkToggle() {
    if (bulk) {
      persist(false, uaeToday());
    } else {
      setShowEnableDialog(true);
    }
  }

  function handleNewInvoiceClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (bulk) {
      e.preventDefault();
      setPendingHref(`/t/${tenantId}/invoices?id=new`);
      setShowConfirmDialog(true);
    }
  }

  function handleConfirmDate() {
    if (pendingHref) {
      const url = `${pendingHref}&supplyAt=${encodeURIComponent(bulkDate)}`;
      setShowConfirmDialog(false);
      setPendingHref(null);
      window.location.href = url;
    }
  }

  function handleChangeDate(newDate: string) {
    persist(true, newDate);
  }

  if (!loaded) return null;

  return (
    <>
      <div className="quick-actions">
        {canInvoice && (
          <Link
            className="primary quick-action-btn"
            href={`/t/${tenantId}/invoices?id=new`}
            onClick={handleNewInvoiceClick}
          >
            New Invoice
          </Link>
        )}
        {canQuote && (
          <Link
            className="secondary quick-action-btn"
            href={`/t/${tenantId}/quotations?id=new`}
          >
            New Quotation
          </Link>
        )}
        <button
          className={`secondary quick-action-btn${bulk ? " bulk-active" : ""}`}
          onClick={handleBulkToggle}
          type="button"
        >
          {bulk ? `Bulk Entry: ${bulkDate}` : "Bulk Entry Mode"}
        </button>
      </div>

      {showEnableDialog && (
        <BulkEntryDialog
          mode="enable"
          initialDate={uaeToday()}
          onConfirm={(date) => {
            persist(true, date);
            setShowEnableDialog(false);
          }}
          onCancel={() => setShowEnableDialog(false)}
        />
      )}

      {showConfirmDialog && (
        <BulkEntryDialog
          mode="confirm"
          initialDate={bulkDate}
          onConfirm={(date) => {
            persist(true, date);
            handleConfirmDate();
          }}
          onChangeDate={handleChangeDate}
          onCancel={() => {
            setShowConfirmDialog(false);
            setPendingHref(null);
          }}
        />
      )}
    </>
  );
}
