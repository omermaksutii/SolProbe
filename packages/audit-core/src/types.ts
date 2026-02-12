export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type FindingExploitability = "likely" | "possible" | "unlikely";
export type FindingConfidence = "high" | "medium" | "low";
export type FindingBlastRadius = "ecosystem" | "protocol" | "single-user";

export type AuditFinding = {
  id: string;
  tool: string;
  rule: string;
  severity: Severity;
  category?: string;
  exploitability?: FindingExploitability;
  confidence?: FindingConfidence;
  blastRadius?: FindingBlastRadius;
  contract?: string;
  message: string;
  reference?: string;
};

export type AuditToolStatus = "passed" | "failed" | "skipped";

export type AuditToolRun = {
  tool: string;
  status: AuditToolStatus;
  summary: string;
  durationMs: number;
};

export type AuditPipelineOptions = {
  contractsRoot?: string;
};

export type AuditRiskProfile = {
  score: number;
  points: number;
  severityCounts: Record<Severity, number>;
  severityPoints: Record<Severity, number>;
  exploitabilityCounts: Record<FindingExploitability, number>;
  confidenceCounts: Record<FindingConfidence, number>;
  blastRadiusCounts: Record<FindingBlastRadius, number>;
};

export type AuditReport = {
  startedAt: string;
  endedAt: string;
  success: boolean;
  findings: AuditFinding[];
  tools: AuditToolRun[];
  score: number;
  risk: AuditRiskProfile;
};
