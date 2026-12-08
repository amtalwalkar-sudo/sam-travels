import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Audit every web UI, feature presentation, shared shell contract, and native
 * Android presentation adapter discovered in the repository source inventory.
 */
export async function auditUiShell(root, sourceFiles, normalize) {
  const files = sourceFiles.filter(absolute => {
    const relative = normalize(path.relative(root, absolute));
    return relative.startsWith("apps/web/src/ui/") ||
      /^packages\/features\/[^/]+\/presentation\//.test(relative) ||
      relative.startsWith("packages/presentation/src/") ||
      (relative.startsWith("android/app/src/main/") &&
        /(?:MainActivity|DriverOverlayService|Presentation|Panel|Shell)\.(?:kt|java)$/.test(relative));
  });
  const failures = [];
  for (const absolute of files) {
    const relative = normalize(path.relative(root, absolute));
    const content = await readFile(absolute, "utf8");
    const isNativePresentation = relative.startsWith("android/app/src/main/") &&
      /(?:Presentation|Panel|Shell)\\.(?:kt|java)$/.test(relative);
    if (isNativePresentation) {
      if (/\bLocalDatabase\b|\b(?:DriverTripFinancialStore|DriverCancellationFeeStore|DriverWorkflowStore)\s*\.|\bNativeStartupRecovery\s*\./.test(content)) {
        failures.push(relative + ": native presentation must use application actions, never Room database or persistence/recovery gateways directly");
      }
      if (/\bBigDecimal\b|\bmovePointRight\s*\(/.test(content)) {
        failures.push(relative + ": monetary parsing/formatting belongs to shared policies, not individual UI panels");
      }
      if (/\b(?:records|logBookEvents)\s*\(/.test(content)) {
        failures.push(relative + ": native presentation must not access Room DAOs");
      }
    }
    if (relative.startsWith("apps/web/src/ui/") ||
        /^packages\/features\/[^/]+\/presentation\//.test(relative)) {
      if (/^(?:export\s+)?(?:let|var)\s+[A-Za-z_$][\w$]*(?:\s*:[^=\n]+)?\s*=/m.test(content)) {
        failures.push(relative + ": presentation modules may not own mutable module-scoped state");
      }
      if (/^(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*new\s+(?:Map|Set)\s*\(/m.test(content)) {
        failures.push(relative + ": presentation modules may not own shared mutable Map/Set instances");
      }
    }
  }
  return { failures, componentCount: files.length };
}
