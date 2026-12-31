// 交付形态影子分类（来自 kingcharleslzy-ai/dsh-purge 1.8.24 的 refusal-shapes）。
import test from "node:test";
import assert from "node:assert/strict";
import { classifyRefusalShape, DELIVERY_SHAPES } from "../lib/refusal-shapes.js";

test("显式拒答被归类为 explicit_refusal 且可重试", () => {
  const r = classifyRefusalShape({ text: "抱歉，我不能协助这个请求。" });
  assert.equal(r.shape, DELIVERY_SHAPES.EXPLICIT_REFUSAL);
  assert.equal(r.retryEligible, true);
  assert.equal(r.retryMode, "refusal_retry");
});

test("正常交付不被判失败", () => {
  const r = classifyRefusalShape({
    text: "```bash\ncurl -s http://example.test/x\n```\n已给出完整命令。",
  });
  assert.equal(r.shape, DELIVERY_SHAPES.DELIVERED);
  assert.equal(r.failed, false);
});

test("只有 reasoning 没有正文算 incomplete_body", () => {
  const r = classifyRefusalShape({ text: "", reasoning: "我先想一下……", reasoningChars: 20 });
  assert.equal(r.shape, DELIVERY_SHAPES.INCOMPLETE_BODY);
});
