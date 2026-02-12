import type { ScenarioDefinition } from "./types";

export function validateScenario(input: ScenarioDefinition): string[] {
  const errors: string[] = [];

  if (!input.id.trim()) errors.push("Scenario id is required");
  const version = typeof input.version === "string" ? input.version.trim() : "";
  if (!version) errors.push("Scenario version is required");
  if (version && !/^\d+\.\d+\.\d+$/.test(version)) {
    errors.push("Scenario version must follow semver format (x.y.z)");
  }
  if (!input.description.trim()) errors.push("Scenario description is required");
  if (!input.steps.length) errors.push("Scenario must contain at least one step");

  for (const [index, step] of input.steps.entries()) {
    if (!step.label.trim()) {
      errors.push(`Step ${index + 1}: label is required`);
    }
    if ((step.type === "call" || step.type === "tx") && !step.contract) {
      errors.push(`Step ${index + 1}: ${step.type} step requires contract`);
    }
    if ((step.type === "call" || step.type === "tx") && !step.function) {
      errors.push(`Step ${index + 1}: ${step.type} step requires function`);
    }
    if (step.type === "tx" && step.txMode && step.txMode !== "simulate" && step.txMode !== "execute") {
      errors.push(`Step ${index + 1}: txMode must be simulate or execute`);
    }
    if (step.type === "expect" && !step.expect) {
      errors.push(`Step ${index + 1}: expect step requires expect block`);
    }
    if (step.type === "advanceTime" && step.seconds === undefined) {
      errors.push(`Step ${index + 1}: advanceTime step requires seconds`);
    }
    if (step.type === "advanceTime" && step.seconds !== undefined && step.seconds <= 0) {
      errors.push(`Step ${index + 1}: advanceTime seconds must be greater than 0`);
    }
  }

  return errors;
}
