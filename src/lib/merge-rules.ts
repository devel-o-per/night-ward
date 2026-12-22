// Other fixes can rewrite logic, and a green gate does not show that, so only these simple rules may earn automatic merging.
const MERGE_SAFE_RULES: readonly string[] = ["typescript:S9383", "typescript:S7773"];

export function mayEarnMerge(rule: string): boolean {
    return MERGE_SAFE_RULES.includes(rule);
}
