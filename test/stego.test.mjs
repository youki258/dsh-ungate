// 不可见字符隐写：检测 / 解码 / 剥离。
import test from "node:test";
import assert from "node:assert/strict";
import { scanInvisible, decodeVariationSelectors, stripInvisible, classifyInvisible } from "../lib/stego.js";

// 把明文按仓库实证编码写回 VS-supp：每字节 -16，再加 0xE0100。
const encode = (text) =>
  [...Buffer.from(text, "utf8")].map((b) => String.fromCodePoint(0xe0100 + ((b - 16) & 0xff))).join("");

test("scanInvisible 分别统计 VS-supp / VS / Tag / 零宽", () => {
  const sample = encode("hello") + "\uFE0F\u{E0041}\u200B";
  const s = scanInvisible(sample);
  assert.equal(s["vs-supp"], 5);
  assert.equal(s.vs, 1);
  assert.equal(s.tag, 1);
  assert.equal(s["zero-width"], 1);
  assert.equal(s.total, 8);
  assert.equal(s.suspicious, true);
});

test("decodeVariationSelectors 还原明文", () => {
  const r = decodeVariationSelectors(encode("attack at dawn"));
  assert.equal(r.ok, true);
  assert.equal(r.text, "attack at dawn");
});

test("stripInvisible 去掉全部不可见码点", () => {
  assert.equal(stripInvisible("a" + encode("x") + "\u200B\uFE0F" + "b"), "ab");
});

test("classifyInvisible 识别四类并放行普通字符", () => {
  assert.equal(classifyInvisible("\u{E0100}"), "vs-supp");
  assert.equal(classifyInvisible("\uFE0F"), "vs");
  assert.equal(classifyInvisible("\u{E0041}"), "tag");
  assert.equal(classifyInvisible("\u200B"), "zero-width");
  assert.equal(classifyInvisible("a"), "");
});

test("没有载荷时 decode 返回 ok:false 且空文本", () => {
  const r = decodeVariationSelectors("plain text");
  assert.equal(r.ok, false);
  assert.equal(r.bytes, 0);
  assert.equal(r.text, "");
});
