import type {
  ApprovalStatus,
  ApprovalTrail,
  ApprovalTrailRun,
  FinancialDocumentDetail,
  FinancialDocumentListItem,
  RbacConfig,
} from "../types/models";
import type { StatusTone } from "./documentStatus";
import { rbacAllows, canApproveFinancialDocuments } from "./rbac";

export function isProcessingRow(item: FinancialDocumentListItem): boolean {
  return Boolean(item.status) && item.approval_status == null && item.total == null;
}

/**
 * Whether purchase (AP) documents need approval in this company. A company can switch approval
 * off (Company Settings, Features): documents are then drafts until someone saves and posts them,
 * with no approver or policy. True while the company is unknown.
 */
export function purchaseApprovalRequired(
  company: { purchase_approval_enabled?: boolean } | null | undefined
): boolean {
  return company?.purchase_approval_enabled !== false;
}

/**
 * Whether a document of *entityType* needs approval: the sales switch for AR (a sales document can
 * reach the payable screen from Home's pending approvals), the purchase switch otherwise.
 */
export function approvalRequiredFor(
  company:
    { purchase_approval_enabled?: boolean; sales_approval_enabled?: boolean } | null | undefined,
  entityType?: string | null
): boolean {
  if (String(entityType || "").toUpperCase() === "AR") {
    return company?.sales_approval_enabled !== false;
  }
  return purchaseApprovalRequired(company);
}

export function approvalLabel(
  status?: ApprovalStatus | null,
  { approvalOff = false }: { approvalOff?: boolean } = {}
): string {
  switch (status) {
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "pending":
      return approvalOff ? "Draft" : "Pending";
    default:
      return "—";
  }
}

export function approvalTone(
  status?: ApprovalStatus | null,
  { approvalOff = false }: { approvalOff?: boolean } = {}
): StatusTone {
  if (approvalOff && status === "pending") {
    // A draft is not waiting for anyone.
    return "neutral";
  }
  switch (status) {
    case "approved":
      return "success";
    case "rejected":
      return "failed";
    case "pending":
      return "queued";
    default:
      return "neutral";
  }
}

function postingStatus(item: FinancialDocumentListItem): string {
  return String(item.gl_posting_status || "").toUpperCase();
}

export function documentLifecycleLabel(
  item: FinancialDocumentListItem,
  { approvalOff = false }: { approvalOff?: boolean } = {}
): string {
  if (isProcessingRow(item)) {
    return item.status || "Processing";
  }
  const posting = postingStatus(item);
  if (posting === "POSTED") {
    return "Posted";
  }
  if (posting === "VOIDED") {
    return "Voided";
  }
  return approvalLabel(item.approval_status, { approvalOff });
}

export function documentLifecycleTone(
  item: FinancialDocumentListItem,
  { approvalOff = false }: { approvalOff?: boolean } = {}
): StatusTone {
  if (isProcessingRow(item)) {
    return "processing";
  }
  const posting = postingStatus(item);
  if (posting === "POSTED") {
    return "success";
  }
  if (posting === "VOIDED") {
    return "failed";
  }
  return approvalTone(item.approval_status, { approvalOff });
}

export function uploaderName(item: FinancialDocumentListItem): string | null {
  const name = (item.created_by || item.created_by_username || "").trim();
  return name || null;
}

export function displayName(
  user?: { first_name?: string; last_name?: string; username?: string } | null
): string {
  if (!user) {
    return "—";
  }
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  return name || user.username || "—";
}

export function vendorName(item: FinancialDocumentListItem): string {
  return item.party?.name || item.suggested_party?.name || "No vendor yet";
}

export type ApprovalActionGate = {
  canApprove: boolean;
  canReject: boolean;
  reason?: string;
};

function denied(reason?: string): ApprovalActionGate {
  return { canApprove: false, canReject: false, reason };
}

export function canActOnApproval(
  doc: FinancialDocumentDetail,
  config: RbacConfig | null | undefined,
  role: string | null | undefined,
  username?: string | null
): ApprovalActionGate {
  if (!canApproveFinancialDocuments(config, role)) {
    return denied();
  }
  if (doc.gl_posting_status === "POSTED") {
    return denied("Posted documents cannot be approved or rejected.");
  }
  if (isProcessingRow(doc)) {
    return denied("Wait until processing finishes.");
  }
  const isOwnDoc = Boolean(username && doc.created_by && doc.created_by === username);
  if (isOwnDoc && !rbacAllows(config, role, "financial_document", "self_approve")) {
    return denied("You cannot approve a document you uploaded.");
  }
  if (!isOwnDoc && !rbacAllows(config, role, "financial_document", "approve")) {
    return denied();
  }
  if (doc.approval_status === "approved") {
    return { canApprove: false, canReject: true };
  }
  if (doc.approval_status === "rejected") {
    return { canApprove: true, canReject: false };
  }
  return { canApprove: true, canReject: true };
}

function trailNames(trail: ApprovalTrail): string[] {
  return (trail.waiting_for || []).map((person) => person?.name).filter(Boolean) as string[];
}

function missingDetails(trail: ApprovalTrail): string {
  return (trail.details_missing || []).filter(Boolean).join(", ");
}

/**
 * Narrow or widen the role-based gate with what the server says about this document.
 *
 * The server knows whose turn it is while a document is pending, and for every document an
 * approval policy covers (approving a rejected one restarts the policy at step 1, so only step 1's
 * approvers or an override may). A document its policy holds until it is complete cannot be
 * approved yet, but an approver may still reject it. Other decided documents keep the role-based
 * gate (reversing a decision is not a step).
 */
export function applyApprovalTrail(
  gate: ApprovalActionGate,
  doc: FinancialDocumentDetail,
  trail: ApprovalTrail | null | undefined
): ApprovalActionGate {
  if (!trail || doc.gl_posting_status === "POSTED") {
    return gate;
  }
  const status = String(doc.approval_status || "").toLowerCase();
  if (!trail.governed_by_policy && status !== "pending") {
    return gate;
  }
  const canApprove = Boolean(trail.can_decide) && status !== "approved";
  const canReject = Boolean(trail.can_decide || trail.can_reject) && status !== "rejected";
  if (canApprove) {
    // Pending: both. Rejected: approving it again (a rejected document cannot be re-rejected).
    return { canApprove, canReject };
  }
  const missing = missingDetails(trail);
  const names = trailNames(trail);
  // The role gate's own reason (say, "you uploaded it") explains a refusal better than the list
  // of approvers, which can include this user.
  const roleDenied = !gate.canApprove && !gate.canReject;
  if (roleDenied && !gate.reason && !canReject) {
    // No approve permission at all: nothing to explain (no hint, as before the trail).
    return gate;
  }
  const roleReason = roleDenied ? gate.reason : undefined;
  const reason = missing
    ? `Complete the document before approval. Missing: ${missing}.`
    : roleReason ||
      (names.length
        ? `Waiting for ${names.join(", ")}.`
        : gate.reason || "This document is not waiting for your decision.");
  return { canApprove, canReject, reason };
}

/** One line for the current state of an approval, or null when there is nothing to add. */
export function approvalProgressLine(trail: ApprovalTrail | null | undefined): string | null {
  if (!trail) {
    return null;
  }
  const missing = missingDetails(trail);
  if (missing) {
    return `Approval starts once the document is complete. Missing: ${missing}`;
  }
  const names = trailNames(trail);
  if (!names.length) {
    return null;
  }
  const step = trail.current_step;
  const who =
    names.length > 1
      ? `${step?.mode === "any" ? "any one of" : "all of"} ${names.join(", ")}`
      : names[0];
  return step
    ? `Step ${step.sequence} of ${step.total_steps}: waiting for ${who}`
    : `Waiting for ${who}`;
}

/** One row per step of the latest approval run: who decided, or who the step is waiting for. */
export function approvalStepRows(
  trail: ApprovalTrail | null | undefined
): { label: string; value: string }[] {
  const run = currentApprovalRun(trail);
  if (!run) {
    return [];
  }
  return run.steps.map((step) => {
    const namesWith = (status: string) =>
      step.assignments
        .filter((assignment) => assignment.status === status)
        .map((assignment) => assignment.approver?.name)
        .filter(Boolean)
        .join(", ");
    let value: string;
    switch (step.status) {
      case "approved":
        value = `Approved by ${namesWith("approved") || "—"}`;
        break;
      case "rejected":
        value = `Rejected by ${namesWith("rejected") || "—"}`;
        break;
      case "pending": {
        const done = namesWith("approved");
        const waiting = `Waiting for ${namesWith("pending") || "—"}`;
        value = done ? `${waiting} (approved by ${done})` : waiting;
        break;
      }
      case "cancelled":
        value = "Cancelled";
        break;
      default:
        value = "Not started";
    }
    return {
      label: step.name ? `Step ${step.sequence}: ${step.name}` : `Step ${step.sequence}`,
      value,
    };
  });
}

/**
 * The run that explains the document's present approval status: the one in progress, or the
 * latest finished one if it produced that status. A cancelled run, or an approved run on a
 * document that was rejected afterwards, no longer describes the document and is left out.
 */
export function currentApprovalRun(
  trail: ApprovalTrail | null | undefined
): ApprovalTrailRun | null {
  const run = trail?.runs?.[0];
  if (!trail || !run) {
    return null;
  }
  if (run.status === "in_progress") {
    return run;
  }
  if (run.status === "approved" || run.status === "rejected") {
    return run.status === trail.approval_status ? run : null;
  }
  return null;
}
