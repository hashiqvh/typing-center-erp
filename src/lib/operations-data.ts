import { closedJobs } from "./job-workflow";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { can } from "./permissions";
import {
  permitted,
  branchWhere,
  checkBranch,
  checkBill,
  checkCustomer,
  checkJob,
} from "./operation-access";
export type Query = {
  employee?: string;
  from?: string;
  to?: string;
  mine?: string;
  serviceId?: string;
  company?: string;
  category?: string;
  id?: string;
  edit?: string;
  q?: string;
  status?: string;
  branch?: string;
  page?: string;
  tab?: string;
  supplyAt?: string;
};
export async function loadOperations(
  tx: Tx,
  ctx: TenantContext,
  section: string,
  q: Query,
) {
  const tenantId = ctx.tenant.id;
  if (section === "services" && (q.id === "new" || q.edit === "1"))
    permitted(ctx, "services.manage");
  if (q.branch) await checkBranch(tx, ctx, q.branch);
  const branch = {
    ...branchWhere(ctx),
    ...(q.branch ? { branchId: q.branch } : {}),
  };
  const search = q.q?.slice(0, 150) ?? "";
  const page = Math.max(1, Math.min(10000, Number(q.page) || 1));
  const selected = q.id && q.id !== "new" ? q.id : null;
  const customer =
    section === "customers" && selected
      ? await checkCustomer(tx, ctx, selected)
      : null;
  const service =
    section === "services" && selected && !q.tab
      ? await tx.service.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: selected } },
        })
      : null;
  const pkg =
    section === "services" && selected && q.tab === "packages"
      ? await tx.package.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: selected } },
        })
      : null;
  const job =
    section === "jobs" && selected ? await checkJob(tx, ctx, selected) : null;
  const bill =
    ["quotations", "invoices"].includes(section) && selected
      ? await checkBill(tx, ctx, selected)
      : null;
  if (
    bill &&
    ((section === "quotations" && bill.kind !== "quote") ||
      (section === "invoices" && bill.kind === "quote"))
  )
    throw new Error("Document type does not match this workspace section");
  const receipt =
    section === "payments" && selected
      ? await tx.receipt.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: selected } },
        })
      : null;
  if (receipt) await checkBranch(tx, ctx, receipt.branchId);
  const customers = await tx.customer.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
    take: 500,
  });
  for (const customerId of [
    q.company,
    customer?.id,
    bill?.customerId,
    job?.customerId,
    receipt?.customerId,
  ].filter(Boolean) as string[]) {
    if (!customers.some((c) => c.id === customerId))
      customers.push(await checkCustomer(tx, ctx, customerId));
  }
  const locations = await tx.serviceLocation.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
  });
  const categories = await tx.serviceCategory.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
  });
  const services = await tx.service.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
    take: 500,
  });
  if (q.serviceId && !services.some((s) => s.id === q.serviceId))
    services.push(
      await tx.service.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: q.serviceId } },
      }),
    );
  const banks = ["quotations", "invoices"].includes(section)
    ? await tx.bankDetail.findMany({
        where: { tenantId, active: true },
        orderBy: [{ isDefault: "desc" }, { bankName: "asc" }],
      })
    : [];
  const branches = await tx.branch.findMany({
    where: {
      tenantId,
      active: true,
      ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
    },
    orderBy: { name: "asc" },
  });
  const members = await tx.membership.findMany({
    where: { tenantId, active: true },
    include: { role: true, user: { select: { id: true, name: true } } },
  });
  const assignees = members.filter(
    (m) =>
      can(m.role, "jobs.manage") &&
      (ctx.role.owner ||
        m.role.owner ||
        m.branchIds.some((id) => ctx.member.branchIds.includes(id))),
  );
  const jobsWhere = {
    tenantId,
    parentJobId: null,
    ...(q.mine === "1" || !can(ctx.role, "jobs.assign")
      ? { assigneeId: ctx.userId }
      : q.employee
        ? { assigneeId: q.employee }
        : {}),
    ...(q.from || q.to
      ? {
          createdAt: {
            ...(q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)
              ? { gte: new Date(`${q.from}T00:00:00+04:00`) }
              : {}),
            ...(q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)
              ? { lte: new Date(`${q.to}T23:59:59.999+04:00`) }
              : {}),
          },
        }
      : {}),
    ...branch,
    ...(q.status ? { status: q.status } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" as const } },
            { reference: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const jobs =
    section === "jobs"
      ? await tx.job.findMany({
          where: jobsWhere,
          orderBy: { createdAt: "desc" },
          take: 50,
          skip: (page - 1) * 50,
        })
      : [];
  const kind = section === "quotations" ? "quote" : "invoice";
  const billsWhere = {
    tenantId,
    ...branch,
    ...(section === "quotations"
      ? { kind: "quote" }
      : { kind: { in: ["invoice", "credit"] } }),
    ...(q.status ? { status: q.status } : {}),
    ...(!can(ctx.role, "invoices.view") && section === "invoices"
      ? { status: "draft", createdBy: ctx.userId, kind: "invoice" }
      : {}),
    ...(search
      ? { number: { contains: search, mode: "insensitive" as const } }
      : {}),
  };
  const bills = ["quotations", "invoices"].includes(section)
    ? await tx.bill.findMany({
        where: billsWhere,
        orderBy: { createdAt: "desc" },
        take: 50,
        skip: (page - 1) * 50,
      })
    : [];
  const customerFilter = customer
    ? { customerId: customer.id }
    : receipt
      ? { customerId: receipt.customerId, branchId: receipt.branchId }
      : {};
  const canFinance = can(ctx.role, "payments.view");
  const invoices =
    canFinance || can(ctx.role, "invoices.view")
      ? await tx.bill.findMany({
          where: {
            tenantId,
            ...branch,
            ...customerFilter,
            kind: "invoice",
            status: "issued",
          },
          orderBy: { createdAt: "desc" },
          ...(customer ? {} : { take: 500 }),
        })
      : [];
  const receiptWhere = {
    tenantId,
    ...branch,
    ...customerFilter,
    ...(section === "payments" && search
      ? {
          OR: [
            { number: { contains: search, mode: "insensitive" as const } },
            { reference: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const receipts =
    canFinance && (section === "payments" || customer)
      ? await tx.receipt.findMany({
          where: receiptWhere,
          orderBy: { createdAt: "desc" },
          ...(customer ? {} : { take: 50, skip: (page - 1) * 50 }),
        })
      : [];
  const invoiceIds = [
    ...new Set(
      [...invoices, ...bills, ...(bill ? [bill] : [])].map((b) => b.id),
    ),
  ];
  const receiptIds = [
    ...new Set([...receipts, ...(receipt ? [receipt] : [])].map((r) => r.id)),
  ];
  const allocations = await tx.allocation.findMany({
    where: {
      tenantId,
      OR: [
        { invoiceId: { in: invoiceIds } },
        { receiptId: { in: receiptIds } },
      ],
    },
    orderBy: { createdAt: "asc" },
  });
  const credits = await tx.bill.findMany({
    where: { tenantId, kind: "credit", parentId: { in: invoiceIds } },
    orderBy: { createdAt: "asc" },
  });
  const adjustments = await tx.paymentAdjustment.findMany({
    where: { tenantId, receiptId: { in: receiptIds } },
    orderBy: { createdAt: "asc" },
  });
  const accessibleJobs =
    can(ctx.role, "documents.view") && customer
      ? await tx.job.findMany({
          where: {
            tenantId,
            ...branchWhere(ctx),
            ...(!can(ctx.role, "jobs.assign")
              ? { assigneeId: ctx.userId }
              : {}),
            OR: [{ customerId: customer.id }, { applicantId: customer.id }],
          },
          select: { id: true },
        })
      : [];
  const legacyJobs = job
    ? await tx.job.findMany({
        where: {
          tenantId,
          parentJobId: job.id,
          ...(!can(ctx.role, "jobs.assign") ? { assigneeId: ctx.userId } : {}),
        },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const relatedJobIds = job ? [job.id, ...legacyJobs.map((j) => j.id)] : [];
  const assets =
    can(ctx.role, "documents.view") && (customer || job)
      ? await tx.asset.findMany({
          where: {
            tenantId,
            ...(job
              ? { jobId: { in: relatedJobIds } }
              : {
                  customerId: customer!.id,
                  OR: [
                    { jobId: null },
                    { jobId: { in: accessibleJobs.map((j) => j.id) } },
                  ],
                }),
          },
          orderBy: { createdAt: "desc" },
        })
      : [];
  const events = job
    ? await tx.jobEvent.findMany({
        where: { tenantId, jobId: { in: relatedJobIds } },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const versions =
    bill && bill.kind === "quote"
      ? await tx.bill.findMany({
          where: {
            tenantId,
            ...branchWhere(ctx),
            OR: [
              { id: bill.parentId ?? "" },
              { parentId: bill.id },
              { sourceQuoteId: bill.id },
            ],
          },
          orderBy: { createdAt: "asc" },
        })
      : [];
  const sequences =
    can(ctx.role, "settings.manage") && section === "invoices"
      ? await tx.documentSequence.findMany({ where: { tenantId, ...branch } })
      : [];
  const matchedCustomerIds = new Set<string>();
  if (search && section === "customers") {
    const visibleKinds = [
      ...(can(ctx.role, "quotes.view") ? ["quote"] : []),
      ...(can(ctx.role, "invoices.view") ? ["invoice"] : []),
    ];
    for (const b of await tx.bill.findMany({
      where: {
        tenantId,
        ...branch,
        kind: { in: visibleKinds },
        number: { contains: search, mode: "insensitive" },
      },
      select: { customerId: true },
      take: 100,
    }))
      matchedCustomerIds.add(b.customerId);
    if (can(ctx.role, "jobs.view"))
      for (const j of await tx.job.findMany({
        where: {
          ...jobsWhere,
          reference: { contains: search, mode: "insensitive" },
        },
        select: { customerId: true },
        take: 100,
      }))
        matchedCustomerIds.add(j.customerId);
    if (can(ctx.role, "documents.view")) {
      for (const d of await tx.customerDocument.findMany({
        where: { tenantId, number: { contains: search, mode: "insensitive" } },
        select: { customerId: true },
        take: 100,
      }))
        matchedCustomerIds.add(d.customerId);
      for (const a of await tx.applicant.findMany({
        where: {
          tenantId,
          OR: [
            { passport: { contains: search, mode: "insensitive" } },
            { emiratesId: { contains: search, mode: "insensitive" } },
          ],
        },
        select: { customerId: true },
        take: 100,
      }))
        matchedCustomerIds.add(a.customerId);
    }
  }
  const customerWhere = {
    tenantId,
    ...(search
      ? {
          OR: [
            { id: { in: [...matchedCustomerIds] } },
            { name: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search } },
            { email: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const filteredCategoryIds = new Set<string>();
  if (q.category && categories.some((c) => c.id === q.category)) {
    filteredCategoryIds.add(q.category);
    let changed = true;
    while (changed) {
      changed = false;
      for (const category of categories) {
        if (
          category.parentId &&
          filteredCategoryIds.has(category.parentId) &&
          !filteredCategoryIds.has(category.id)
        ) {
          filteredCategoryIds.add(category.id);
          changed = true;
        }
      }
    }
  }
  const serviceWhere = {
    tenantId,
    ...(q.category ? { categoryId: { in: [...filteredCategoryIds] } } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { category: { contains: search, mode: "insensitive" as const } },
            { location: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const rowsCustomers =
    section === "customers"
      ? await tx.customer.findMany({
          where: customerWhere,
          orderBy: { name: "asc" },
          take: 50,
          skip: (page - 1) * 50,
        })
      : [];
  const rowsServices =
    section === "services"
      ? await tx.service.findMany({
          where: serviceWhere,
          orderBy: { name: "asc" },
          take: 50,
          skip: (page - 1) * 50,
        })
      : [];
  const rowsPackages =
    section === "services"
      ? await tx.package.findMany({
          where: { tenantId },
          orderBy: { name: "asc" },
        })
      : [];
  const count =
    section === "customers"
      ? await tx.customer.count({ where: customerWhere })
      : section === "services"
        ? await tx.service.count({ where: serviceWhere })
        : section === "jobs"
          ? await tx.job.count({ where: jobsWhere })
          : section === "payments"
            ? await tx.receipt.count({ where: receiptWhere })
            : await tx.bill.count({ where: billsWhere });
  const customerDocuments =
    customer && can(ctx.role, "documents.view")
      ? await tx.customerDocument.findMany({
          where: { tenantId, customerId: customer.id },
          orderBy: { createdAt: "desc" },
        })
      : [];
  const companyEmployees =
    customer?.kind === "company"
      ? await tx.customer.findMany({
          where: { tenantId, companyId: customer.id },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            active: true,
          },
          orderBy: { name: "asc" },
        })
      : [];
  const accounts =
    ["payments", "invoices"].includes(section) &&
    can(ctx.role, "payments.collect")
      ? await tx.moneyAccount.findMany({
          where: { tenantId, ...branchWhere(ctx), active: true },
          select: { id: true, name: true, kind: true, branchId: true },
        })
      : [];
  const jobCosts =
    job && can(ctx.role, "costs.view")
      ? await tx.expense.findMany({
          where: { tenantId, jobId: { in: relatedJobIds }, status: "approved" },
          select: { id: true, number: true, total: true },
        })
      : [];
  const jobCostCredits = jobCosts.length
    ? await tx.expenseCredit.aggregate({
        where: { tenantId, expenseId: { in: jobCosts.map((e) => e.id) } },
        _sum: { total: true },
      })
    : null;
  const customerHistory: {
    kind: string;
    label: string;
    status: string;
    date: string;
    href: string;
    branch: string;
  }[] = [];
  if (customer) {
    const visibleKinds = [
      ...(can(ctx.role, "quotes.view") ? ["quote"] : []),
      ...(can(ctx.role, "invoices.view") ? ["invoice", "credit"] : []),
    ];
    const records = await tx.bill.findMany({
      where: {
        tenantId,
        ...branch,
        customerId: customer.id,
        kind: { in: visibleKinds },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    for (const b of records)
      customerHistory.push({
        kind: b.kind === "quote" ? "Quotations" : "Invoices",
        label: b.number ?? "Draft",
        status: b.status,
        date: b.createdAt.toISOString().slice(0, 10),
        href: `/t/${tenantId}/${b.kind === "quote" ? "quotations" : "invoices"}?id=${b.id}`,
        branch: branches.find((x) => x.id === b.branchId)?.name ?? "",
      });
    if (can(ctx.role, "jobs.view"))
      for (const j of await tx.job.findMany({
        where: { ...jobsWhere, customerId: customer.id },
        orderBy: { createdAt: "desc" },
        take: 100,
      }))
        customerHistory.push({
          kind: "Jobs",
          label: j.title,
          status: j.status,
          date: j.createdAt.toISOString().slice(0, 10),
          href: `/t/${tenantId}/jobs?id=${j.id}`,
          branch: branches.find((x) => x.id === j.branchId)?.name ?? "",
        });
    for (const r of receipts)
      customerHistory.push({
        kind: "Payments",
        label: r.number,
        status: r.method,
        date: r.paidAt.toISOString().slice(0, 10),
        href: `/t/${tenantId}/payments?id=${r.id}`,
        branch: branches.find((x) => x.id === r.branchId)?.name ?? "",
      });
    for (const a of assets)
      customerHistory.push({
        kind: "Documents",
        label: a.name,
        status:
          a.expiresAt && a.expiresAt < new Date() ? "Expired" : "Available",
        date: a.createdAt.toISOString().slice(0, 10),
        href: `/t/${tenantId}/files/${a.id}`,
        branch: "",
      });
    if (can(ctx.role, "notifications.send"))
      for (const n of await tx.notification.findMany({
        where: { tenantId, ...branch, customerId: customer.id },
        orderBy: { createdAt: "desc" },
        take: 100,
      }))
        customerHistory.push({
          kind: "Notifications",
          label: n.subject,
          status: n.status,
          date: n.createdAt.toISOString().slice(0, 10),
          href: `/t/${tenantId}/notifications`,
          branch: branches.find((x) => x.id === n.branchId)?.name ?? "",
        });
    customerHistory.sort((a, b) => b.date.localeCompare(a.date));
  }
  const transferInvoices =
    receipt &&
    can(ctx.role, "credit.transfer") &&
    can(ctx.role, "invoices.view")
      ? await tx.bill.findMany({
          where: {
            tenantId,
            ...branchWhere(ctx),
            branchId: {
              in: branches
                .map((b) => b.id)
                .filter((id) => id !== receipt.branchId),
            },
            customerId: receipt.customerId,
            kind: "invoice",
            status: "issued",
          },
          select: { id: true, number: true, branchId: true },
          take: 100,
        })
      : [];
  const refundReservations = await tx.approval.findMany({
    where: {
      tenantId,
      kind: "receipt.refund",
      targetId: { in: receiptIds },
      status: "submitted",
    },
    select: { targetId: true, payload: true },
  });
  const branchPrices = await tx.servicePrice.findMany({
    where: { tenantId, ...branchWhere(ctx) },
  });
  const applicants = customer
    ? await tx.applicant.findMany({
        where: { tenantId, customerId: customer.id },
        orderBy: { name: "asc" },
      })
    : [];
  const invoiceJob =
    bill && can(ctx.role, "jobs.view")
      ? await tx.job.findFirst({
          where: { tenantId, billId: bill.id, parentJobId: null },
        })
      : null;
  const jobNotifications = job
    ? await tx.notification.findMany({
        where: {
          tenantId,
          kind: "application",
          entityId: { in: relatedJobIds },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    : [];
  const jobActors = job
    ? await tx.user.findMany({
        where: {
          id: {
            in: [
              ...events.map((e) => e.actorId),
              ...jobNotifications.map((n) => n.actorId),
            ],
          },
        },
        select: { id: true, name: true },
      })
    : [];
  const jobApplicant = job?.applicantRecordId
    ? await tx.applicant.findFirst({
        where: { tenantId, id: job.applicantRecordId },
        select: { name: true, relationship: true, phone: true },
      })
    : null;
  return {
    jobActors,
    invoiceJob,
    jobNotifications,
    jobApplicant,
    legacyJobs,
    customerHistory,
    transferInvoices,
    refundReservations,
    applicants,
    branchPrices,
    banks,
    locations,
    categories,
    customerDocuments,
    companyEmployees,
    accounts,
    jobCosts,
    jobCostCredits,
    ctx,
    customer,
    service,
    pkg,
    job,
    bill,
    receipt,
    customers,
    services,
    branches,
    assignees,
    jobs,
    bills,
    invoices,
    receipts,
    allocations,
    credits,
    adjustments,
    assets,
    events,
    versions,
    sequences,
    rowsCustomers,
    rowsServices,
    rowsPackages,
    page,
    count,
    kind,
  };
}
export type OperationsData = Awaited<ReturnType<typeof loadOperations>>;
