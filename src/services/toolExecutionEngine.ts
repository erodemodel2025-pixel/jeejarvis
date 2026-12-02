import { ToolExecutionManager, type ToolExecutionResult } from '../managers/toolExecutionManager';

export type { ToolExecutionResult };

/**
 * Autonomous Tool Execution Engine for JARVIS-ORB / JEE JARVIS
 *
 * Delegates to ToolExecutionManager with safe recursive-descent evaluation
 * (safe for browser/worker and server execution).
 */
export class ToolExecutionEngine {
  static extractMathExpression(rawMessage: string): string | null {
    return ToolExecutionManager.extractMathExpression(rawMessage);
  }

  static calculateMath(expression: string): ToolExecutionResult {
    return ToolExecutionManager.calculateMath(expression);
  }

  static verifyTneaCutoff(maths: number, physics: number, chemistry: number): ToolExecutionResult {
    return ToolExecutionManager.verifyTneaCutoff(maths, physics, chemistry);
  }

  static verifyPhysicsFormula(
    formulaType: 'projectile_range' | 'projectile_height' | 'kinetic_energy' | 'ohms_law' | 'capacitor_energy_loss',
    params: Record<string, number>
  ): ToolExecutionResult {
    return ToolExecutionManager.verifyPhysicsFormula(formulaType, params);
  }

  static generateMcq(subject: 'Physics' | 'Chemistry' | 'Mathematics' | 'Biology', topic: string): ToolExecutionResult {
    return ToolExecutionManager.generateMcq(subject, topic);
  }

  static parseIntent(message: string): { intent: string; parameters?: any } {
    return ToolExecutionManager.parseIntent(message);
  }
}
