import type { PluginPermission } from "./permissions.ts";

// What a plugin can react to. An event says what happened and to which
// record; the plugin then reads the record, as far as it may. The names are
// those of Flawtrail's audit log.

export const PLUGIN_EVENTS = {
  // engagements
  created_engagement: { label: "An engagement is created", needs: "read:engagements" },
  updated_engagement: { label: "An engagement is changed", needs: "read:engagements" },
  changed_engagement_status: { label: "An engagement moves to another status", needs: "read:engagements" },
  updated_scope: { label: "The scope changes", needs: "read:engagements" },
  delivered_report: { label: "A report is delivered", needs: "read:engagements" },
  imported_scan: { label: "A scan is imported", needs: "read:engagements" },
  imported_findings: { label: "Findings are imported from files", needs: "read:engagements" },
  // released findings
  released_finding: { label: "A finding is released to its owners", needs: "read:findings" },
  changed_remediation: { label: "The remediation of a finding changes", needs: "read:findings" },
  assigned_finding: { label: "A finding gets someone to fix it", needs: "read:findings" },
  requested_retest: { label: "A retest is asked for", needs: "read:findings" },
  retest_passed: { label: "A retest shows the fix works", needs: "read:findings" },
  retest_failed: { label: "A retest shows it is still open", needs: "read:findings" },
  accepted_risk: { label: "The risk of a finding is accepted", needs: "read:findings" },
  risk_acceptance_expired: { label: "A risk acceptance ends", needs: "read:findings" },
  marked_false_positive: { label: "A finding is marked as a false positive", needs: "read:findings" },
  // findings before release
  created_finding: { label: "A finding is created", needs: "read:drafts" },
  edited_finding: { label: "A finding is edited", needs: "read:drafts" },
  changed_severity: { label: "The severity of a finding changes", needs: "read:drafts" },
  submitted_finding: { label: "A finding is sent to QA", needs: "read:drafts" },
  approved_finding: { label: "A finding passes QA", needs: "read:drafts" },
  requested_finding_changes: { label: "QA asks for changes", needs: "read:drafts" },
  accepted_triage: { label: "A finding is accepted from triage", needs: "read:drafts" },
  dismissed_finding: { label: "A finding is dismissed", needs: "read:drafts" },
  agent_submitted_finding: { label: "An agent submits a finding", needs: "read:drafts" },
  // systems
  created_system: { label: "A system is added", needs: "read:systems" },
  updated_system: { label: "A system is changed", needs: "read:systems" },
  updated_owners: { label: "The owners of a system change", needs: "read:systems" },
  // tests that people ask for
  asked_for_test: { label: "Somebody asks for a test", needs: "read:systems" },
  planned_test_request: { label: "A test somebody asked for is planned", needs: "read:engagements" },
  declined_test_request: { label: "A test somebody asked for is declined", needs: "read:systems" },
} as const satisfies Record<string, { label: string; needs: PluginPermission }>;

export type PluginEventName = keyof typeof PLUGIN_EVENTS;
export const ALL_PLUGIN_EVENTS = Object.keys(PLUGIN_EVENTS) as [PluginEventName, ...PluginEventName[]];
