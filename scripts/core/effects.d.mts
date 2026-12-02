export function classifyDescription(description: string): { kind: string; element?: string } | null;
export function renderEffectText(template: string, effect: { diceNum?: number; diceSide?: number; value?: number }): string;
export function cleanDescription(text: unknown): string;
export function fingerprint(value: unknown): string;
export const unknownTemplateTokens: Map<string, string>;
