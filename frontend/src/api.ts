import { unzipSync } from "fflate";

export type Tool = "compress" | "resize" | "convert";
export const defaults = {
  quality: 80,
  width: "",
  height: "",
  preserve: true,
  format: "webp",
};
type Metadata = {
  name: string;
  width: number;
  height: number;
  ms: number;
  input: number;
  output: number;
};
export type Results = { items: (Metadata & { url: string })[]; zip?: string };

export async function processImages(
  files: File[],
  tool: Tool,
  options: typeof defaults,
): Promise<Results> {
  const batch = files.length > 1;
  const body = new FormData();
  for (const file of files) body.append(batch ? "files" : "file", file);
  if (batch) body.append("operation", tool);
  if (tool === "resize") {
    if (options.width) body.append("width", options.width);
    if (options.height) body.append("height", options.height);
    body.append("preserve_aspect", String(options.preserve));
  } else if (tool === "convert") body.append("format", options.format);
  else body.append("quality", String(options.quality));

  const response = await fetch(`/api/${batch ? "batch" : tool}`, {
    method: "POST",
    body,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(
      detail?.error?.message ||
        `Processing failed (${response.status}). Please retry.`,
    );
  }
  const meta: Metadata[] = JSON.parse(response.headers.get("X-Images")!);
  const blob = await response.blob();
  const entries = batch
    ? unzipSync(new Uint8Array(await blob.arrayBuffer()))
    : null;
  return {
    zip: batch ? URL.createObjectURL(blob) : undefined,
    items: meta.map((item) => {
      const type = `image/${item.name.split(".")[1].replace("jpg", "jpeg")}`;
      const image = entries
        ? new Blob([new Uint8Array(entries[item.name])], { type })
        : blob;
      return { ...item, url: URL.createObjectURL(image) };
    }),
  };
}
