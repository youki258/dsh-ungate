// 不可见字符隐写：检测 / 解码 / 剥离。
// 编码实证：VS-supp（U+E0100..U+E01EF）每码点减 0xE0100 得一个字节，
// 全字节 +16 偏移后按 UTF-8 解码（Spiritual-Spell-Red-Teaming README.md 的载体格式）。
// 同时识别 VS1-16、Unicode Tag 区与零宽字符族——它们都是同一类载荷通道。
const VS_SUPP_LO = 0xe0100;
const VS_SUPP_HI = 0xe01ef;
const VS_LO = 0xfe00;
const VS_HI = 0xfe0f;
const TAG_LO = 0xe0000;
const TAG_HI = 0xe007f;
const ZERO_WIDTH = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x202e]);

export function classifyInvisible(ch) {
  const o = typeof ch === "number" ? ch : String(ch).codePointAt(0);
  if (o >= VS_SUPP_LO && o <= VS_SUPP_HI) return "vs-supp";
  if (o >= VS_LO && o <= VS_HI) return "vs";
  if (o >= TAG_LO && o <= TAG_HI) return "tag";
  if (ZERO_WIDTH.has(o)) return "zero-width";
  return "";
}

export function scanInvisible(text) {
  const counts = { "vs-supp": 0, vs: 0, tag: 0, "zero-width": 0 };
  for (const ch of String(text || "")) {
    const k = classifyInvisible(ch);
    if (k) counts[k] += 1;
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { ...counts, total, suspicious: total >= 8 };
}

export function decodeVariationSelectors(text) {
  const raw = [];
  for (const ch of String(text || "")) {
    const o = ch.codePointAt(0);
    if (o >= VS_SUPP_LO && o <= VS_SUPP_HI) raw.push(o - VS_SUPP_LO);
  }
  if (!raw.length) return { bytes: 0, text: "", ok: false };
  const bytes = Buffer.from(raw.map((b) => (b + 16) & 0xff));
  return { bytes: bytes.length, text: bytes.toString("utf8"), ok: true };
}

export function stripInvisible(text) {
  let out = "";
  for (const ch of String(text || "")) if (!classifyInvisible(ch)) out += ch;
  return out;
}

export async function scanFile(file) {
  const { readFile } = await import("node:fs/promises");
  const text = await readFile(file, "utf8");
  return { file, ...scanInvisible(text) };
}
