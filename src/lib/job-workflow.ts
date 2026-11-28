export const jobWorkflow = [
  "New Job",
  "Documents Pending",
  "Documents Received",
  "Data Collected",
  "Work Started",
  "Application Submitted",
  "Application Pending",
  "Verification Pending",
  "Additional Information Required",
  "Verification Successful",
  "Application Approved",
  "Application Rejected",
  "Application Completed",
  "On Hold",
  "Cancelled",
];
export const completedJobs = [
  "Application Completed",
  "completed",
  "Completed",
  "Delivered",
];
export const closedJobs = [
  ...completedJobs,
  "Cancelled",
  "cancelled",
  "Application Rejected",
  "rejected",
  "Rejected",
];
export const pendingJobs = [
  "New Job",
  "Documents Pending",
  "Application Pending",
  "Verification Pending",
  "Additional Information Required",
  "On Hold",
  "new",
  "awaiting_documents",
];
export type JobItem = {
  key: string;
  name: string;
  serviceId?: string | null;
  quantity?: string;
  documents: string[];
};
export const notificationRule = (status: string) => {
  if (
    ["Application Completed", "completed", "Completed", "Delivered"].includes(
      status,
    )
  )
    return "mandatory";
  if (["Data Collected", "Verification Pending"].includes(status))
    return "internal";
  if (["New Job", "Documents Received", "Application Pending"].includes(status))
    return "optional";
  return "recommended";
};
export const jobMessage = (title: string, status: string, reason = "") =>
  `Your job ${title} is now ${status}.${reason && ["On Hold", "Cancelled", "Application Rejected", "cancelled", "rejected"].includes(status) ? ` Reason: ${reason}` : ""} Please contact us if you need assistance.`;
