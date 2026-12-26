export interface AiImage {
  /** Shown before the picture, so that the text can refer to it. */
  label: string;
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  /** Base64. */
  data: string;
}

export interface AiStreamInput {
  system: string;
  user: string;
  /** Shown before the text, each after its label. */
  images?: AiImage[];
  model: string;
  apiKey: string;
  baseUrl: string;
  /** Azure only. */
  deployment?: string;
  apiVersion?: string;
  /** How much work the answer takes; "code" also allows long answers. */
  depth: "passage" | "document" | "code";
  signal: AbortSignal;
}
