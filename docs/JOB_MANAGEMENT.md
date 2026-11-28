# Jobs and workload tracking

The Applications section is renamed Jobs. Issuing an invoice no longer creates per-service applications. Use Create Job on an issued invoice; it includes every invoice line and does not require payment. View Job replaces the action. A database constraint and transactional invoice lock prevent duplicates.

Historical invoice applications retain their IDs, references, files and event history. The earliest record is the combined invoice job; other historical records remain linked beneath it. Existing assignments and statuses are retained for review rather than overwritten. New jobs use one assignee and the shared status workflow.

Service checklists are captured per invoice item when a job is created. Uploads identify the service and requirement, mark that requirement received and add an employee/time-stamped event. Manual collection confirmations remain available. Service checklist changes do not rewrite existing job requirements.

Assigned staff manage their own jobs. Managers with jobs.assign can inspect workloads and reassign within permitted branches. Dashboard/list filters support employee, branch (header), creation date and status. Overdue means a non-closed job past its due date.

Ordinary status messages show an email preview and require explicit selection plus notifications.send. Data Collected and Verification Pending remain internal. Completion always records a notification without requiring notifications.send. Missing email/SMTP produces a visible Failed record, never a false Sent status. Configure SMTP_URL/MAIL_FROM and schedule the existing per-tenant notification worker to deliver queued messages. WhatsApp/SMS are unavailable until an integration is installed. SMTP acceptance records Sent; Delivered is reserved for actual provider delivery evidence (no delivery webhook is configured).

Issued invoices and historical PDFs are unchanged. This change is validated locally; deployment is separate.
