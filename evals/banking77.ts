/** Downloads BANKING77 (CC BY 4.0) into data/, which is not committed, and reads it. */
const SOURCE = "https://raw.githubusercontent.com/PolyAI-LDN/task-specific-datasets/57ec275d8078af65b7731c2a98be812d844a6d6b/banking_data/";

export interface Labelled { text: string; topic: string }

export async function banking77(split: "train" | "test"): Promise<Labelled[]> {
  const path = new URL(`../data/${split}.csv`, import.meta.url);
  if (!(await Bun.file(path).exists())) {
    const reply = await fetch(`${SOURCE}${split}.csv`);
    if (!reply.ok) throw new Error(`Download failed: ${reply.status}`);
    await Bun.write(path, await reply.text());
  }
  const rows = [...(await Bun.file(path).text()).matchAll(/(?:"((?:[^"]|"")*)"|([^",\n]*)),([^,\n\r]+)\r?\n/g)];
  return rows.slice(1).map(([, quoted, plain, topic]) => ({
    text: (quoted?.replaceAll('""', '"') ?? plain!).replace(/\s+/g, " ").trim(), topic: topic!,
  }));
}
