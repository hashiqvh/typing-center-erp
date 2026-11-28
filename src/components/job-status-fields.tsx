"use client";
import { useState } from "react";
import { jobWorkflow, jobMessage, notificationRule } from "@/lib/job-workflow";
export function JobStatusFields({
  status: initial,
  title,
  canNotify,
  workflow = [],
}: {
  status: string;
  title: string;
  canNotify: boolean;
  workflow?: string[];
}) {
  const [status, setStatus] = useState(initial),
    [reason, setReason] = useState(""),
    [notify, setNotify] = useState(false);
  const rule = notificationRule(status),
    changed = status !== initial;
  return (
    <>
      <label className="field">
        Job status
        <select
          aria-label="Job status"
          name="status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setNotify(false);
          }}
        >
          {[...new Set([initial, ...jobWorkflow, ...workflow])].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Update reason / note
        <input
          name="eventNote"
          required
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={
            ["On Hold", "Cancelled", "Application Rejected"].includes(status)
              ? "Explain the reason for this status"
              : "Describe this update"
          }
        />
      </label>
      {changed && (
        <div className="full notice">
          {rule === "internal" ? (
            <p>
              This is an internal update. No customer notification will be sent.
            </p>
          ) : (
            <>
              <strong>Customer notification · Email</strong>
              <p>{jobMessage(title, status, reason)}</p>
              {rule === "mandatory" ? (
                <p>
                  Completion automatically queues a customer notification.
                  Missing contact or delivery settings will be recorded as a
                  failure for follow-up.
                </p>
              ) : canNotify ? (
                <label className="check">
                  <input
                    type="checkbox"
                    name="notify"
                    checked={notify}
                    onChange={(e) => setNotify(e.target.checked)}
                  />
                  Send this notification ({rule})
                </label>
              ) : (
                <p>Your role cannot send ordinary customer notifications.</p>
              )}
              <small>
                WhatsApp and SMS are not connected. Email delivery depends on
                your configured provider.
              </small>
            </>
          )}
        </div>
      )}
    </>
  );
}
