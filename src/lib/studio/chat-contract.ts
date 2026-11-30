import { z } from "zod";
export const aiActionSchema = z.object({
  assetId: z.string(),
  color: z.string().nullable(),
  secondaryColor: z.string().nullable(),
  changes: z.array(z.object({ key: z.string(), value: z.number().finite() })).max(30),
});
export const chatResultSchema = z.object({
  reply: z.string(),
  actions: z.array(aiActionSchema).max(20),
  searchQuery: z.string().nullable(),
});
export type AIAction = z.infer<typeof aiActionSchema>;
export function partialReply(raw: string) {
  const match = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(raw);
  if (!match?.[1]) return "";
  let text = match[1];
  if (text.endsWith("\\")) text = text.slice(0, -1);
  try {
    return JSON.parse(`"${text}"`) as string;
  } catch {
    return "";
  }
}
