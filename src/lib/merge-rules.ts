// Other fixes can rewrite logic, and a green gate does not show that, so only these simple rules may earn automatic merging.
const MERGE_SAFE_RULES: readonly string[] = ["typescript:S9383", "typescript:S7773"];

/** Fixes whose rewrite can change what the code does on inputs the rule never names, so their behaviour is compared too. */
export function rewritesLogic(rule: string): boolean {
    return ["typescript:S8786", "typescript:S2310", "typescript:S3516"].includes(rule);
}

export function mayEarnMerge(rule: string): boolean {
    return MERGE_SAFE_RULES.includes(rule);
}
