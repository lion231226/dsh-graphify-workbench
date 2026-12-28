/**
 * Adapter that lets the workbench's optional AI scope review use the DSH host's
 * own configured model service (`ctx.llm`) instead of requiring a separate API
 * key. This is metadata-only planning through the same provider/account the
 * user already uses for chat; provider wire details stay in the host adapters.
 */
export interface HostLlmTextRequest {
    system: string;
    user: string;
    maxTokens?: number;
    temperature?: number;
    timeoutMs?: number;
}
export interface HostLlmText {
    (request: HostLlmTextRequest): Promise<string>;
    /** Best-effort provider/model label for logs and the scope card. */
    label?: string;
}
/**
 * Create a text-generation adapter over the DSH host's `ctx.llm` service.
 * Returns undefined when the host exposes no usable LLM service, so callers can
 * fall back to their own API-key path or to deterministic rules.
 */
export declare function createHostLlmText(ctx: unknown, plugin?: string): HostLlmText | undefined;
