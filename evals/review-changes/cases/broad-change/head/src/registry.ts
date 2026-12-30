import { accountLocked } from "./templates/account-locked.ts";
import { agentMentioned } from "./templates/agent-mentioned.ts";
import { commentAdded } from "./templates/comment-added.ts";
import { invoiceOverdue } from "./templates/invoice-overdue.ts";
import { passwordReset } from "./templates/password-reset.ts";
import { reportReady } from "./templates/report-ready.ts";
import { teamInvite } from "./templates/team-invite.ts";
import { ticketAssigned } from "./templates/ticket-assigned.ts";
import { ticketMerged } from "./templates/ticket-merged.ts";
import { ticketClosed } from "./templates/ticket-closed.ts";
import { ticketReopened } from "./templates/ticket-reopened.ts";
import type { Kind } from "./types.ts";

export const kinds: ReadonlyMap<string, Kind> = new Map([
  ["account-locked", accountLocked],
  ["agent-mentioned", agentMentioned],
  ["comment-added", commentAdded],
  ["invoice-overdue", invoiceOverdue],
  ["password-reset", passwordReset],
  ["report-ready", reportReady],
  ["team-invite", teamInvite],
  ["ticket-assigned", ticketAssigned],
  ["ticket-merged", ticketMerged],
  ["ticket-closed", ticketClosed],
  ["ticket-reopened", ticketReopened],
]);
