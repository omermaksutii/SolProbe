import type {
  AuditFinding,
  AuditRiskProfile,
  FindingBlastRadius,
  FindingConfidence,
  FindingExploitability,
  Severity,
} from "./types";

const SEVERITY_WEIGHTS: Record<Severity, number> = {
  critical: 45,
  high: 20,
  medium: 8,
  low: 3,
  info: 1,
};

const EXPLOITABILITY_MULTIPLIER: Record<FindingExploitability, number> = {
  likely: 1.3,
  possible: 1.0,
  unlikely: 0.7,
};

const CONFIDENCE_MULTIPLIER: Record<FindingConfidence, number> = {
  high: 1.15,
  medium: 1.0,
  low: 0.85,
};

const BLAST_RADIUS_MULTIPLIER: Record<FindingBlastRadius, number> = {
  ecosystem: 1.3,
  protocol: 1.15,
  "single-user": 1.0,
};

function emptySeverityCounts(): Record<Severity, number> {
  return {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
}

function emptyExploitabilityCounts(): Record<FindingExploitability, number> {
  return {
    likely: 0,
    possible: 0,
    unlikely: 0,
  };
}

function emptyConfidenceCounts(): Record<FindingConfidence, number> {
  return {
    high: 0,
    medium: 0,
    low: 0,
  };
}

function emptyBlastRadiusCounts(): Record<FindingBlastRadius, number> {
  return {
    ecosystem: 0,
    protocol: 0,
    "single-user": 0,
  };
}

function inferExploitability(finding: AuditFinding): FindingExploitability {
  if (finding.exploitability) return finding.exploitability;
  if (finding.severity === "critical" || finding.severity === "high") return "likely";
  if (finding.severity === "medium") return "possible";
  return "unlikely";
}

function inferConfidence(finding: AuditFinding): FindingConfidence {
  if (finding.confidence) return finding.confidence;
  if (finding.tool.startsWith("foundry")) return "high";
  if (finding.tool === "slither") return "medium";
  return "medium";
}

function inferBlastRadius(finding: AuditFinding): FindingBlastRadius {
  if (finding.blastRadius) return finding.blastRadius;
  if (finding.severity === "critical") return "ecosystem";
  if (finding.severity === "high" || finding.severity === "medium") return "protocol";
  return "single-user";
}

export function calculateRiskProfile(findings: AuditFinding[]): AuditRiskProfile {
  const severityCounts = emptySeverityCounts();
  const severityPoints = emptySeverityCounts();
  const exploitabilityCounts = emptyExploitabilityCounts();
  const confidenceCounts = emptyConfidenceCounts();
  const blastRadiusCounts = emptyBlastRadiusCounts();

  let points = 0;

  for (const finding of findings) {
    const severity = finding.severity;
    const exploitability = inferExploitability(finding);
    const confidence = inferConfidence(finding);
    const blastRadius = inferBlastRadius(finding);

    const base = SEVERITY_WEIGHTS[severity];
    const weighted = Math.ceil(
      base *
        EXPLOITABILITY_MULTIPLIER[exploitability] *
        CONFIDENCE_MULTIPLIER[confidence] *
        BLAST_RADIUS_MULTIPLIER[blastRadius],
    );

    severityCounts[severity] += 1;
    severityPoints[severity] += weighted;
    exploitabilityCounts[exploitability] += 1;
    confidenceCounts[confidence] += 1;
    blastRadiusCounts[blastRadius] += 1;
    points += weighted;
  }

  const score = Math.max(0, 100 - points);

  return {
    score,
    points,
    severityCounts,
    severityPoints,
    exploitabilityCounts,
    confidenceCounts,
    blastRadiusCounts,
  };
}

export function calculateRiskScore(findings: AuditFinding[]): number {
  return calculateRiskProfile(findings).score;
}
