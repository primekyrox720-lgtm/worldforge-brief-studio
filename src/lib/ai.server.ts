import { generateResponse, GatewayError } from "@lovable.dev/ai-gateway";

export async function callJson<T>(instructions: string, input: string, name: string, schema: Record<string, unknown>): Promise<T> {
  try {
    const res = await generateResponse({
      model: "openai/gpt-6-astra",
      instructions,
      input,
      text: { format: { type: "json_schema", name, schema, strict: true } },
    });
    let text = "";
    for (const item of res.output ?? []) {
      if (item.type === "message") for (const c of item.content) if (c.type === "output_text") text += c.text;
    }
    return JSON.parse(text) as T;
  } catch (err) {
    if (err instanceof GatewayError) console.error("[ai] gateway error", err.code, err.httpStatus, err.ids);
    else console.error("[ai] error", err);
    throw new Error("AI_UNAVAILABLE");
  }
}
