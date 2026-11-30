"use client";
import { useState } from "react";

type EnableProps = {
  mode: "enable";
  initialDate: string;
  onConfirm: (date: string) => void;
  onCancel: () => void;
  onChangeDate?: never;
};

type ConfirmProps = {
  mode: "confirm";
  initialDate: string;
  onConfirm: (date: string) => void;
  onCancel: () => void;
  onChangeDate: (date: string) => void;
};

type Props = EnableProps | ConfirmProps;

export function BulkEntryDialog(props: Props) {
  const { mode, initialDate, onConfirm, onCancel } = props;
  const [date, setDate] = useState(initialDate);
  const [changingDate, setChangingDate] = useState(false);

  if (mode === "enable") {
    return (
      <div className="modal-overlay" role="dialog" aria-modal="true">
        <div className="modal-content">
          <h2>Enable Bulk Entry Mode</h2>
          <p>
            Select the working date. All new invoices you create will use this
            date as the supply date until you disable Bulk Entry Mode.
          </p>
          <label className="field">
            Working date
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              autoFocus
            />
          </label>
          <div className="modal-actions">
            <button
              className="primary"
              type="button"
              onClick={() => onConfirm(date)}
              disabled={!date}
            >
              Enable Bulk Entry
            </button>
            <button className="secondary" type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  // mode === "confirm"
  if (changingDate) {
    return (
      <div className="modal-overlay" role="dialog" aria-modal="true">
        <div className="modal-content">
          <h2>Change Working Date</h2>
          <label className="field">
            New working date
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              autoFocus
            />
          </label>
          <div className="modal-actions">
            <button
              className="primary"
              type="button"
              onClick={() => {
                props.onChangeDate(date);
                setChangingDate(false);
                onConfirm(date);
              }}
              disabled={!date}
            >
              Confirm Date
            </button>
            <button
              className="secondary"
              type="button"
              onClick={() => setChangingDate(false)}
            >
              Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal-content">
        <h2>Bulk Entry Mode Active</h2>
        <p>
          This invoice will be created with supply date{" "}
          <strong>{date}</strong>.
        </p>
        <div className="modal-actions">
          <button
            className="primary"
            type="button"
            onClick={() => onConfirm(date)}
          >
            Confirm Date {date}
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => setChangingDate(true)}
          >
            Change Date
          </button>
          <button className="secondary" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
