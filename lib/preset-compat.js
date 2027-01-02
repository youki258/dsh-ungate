import { removeTreeNoFollowSync } from "./remove-tree.js";
// Translate legacy child-tool policies to native child Agent Presets. The user's
// source YAML is deliberately retained: migration changes the registered
// composition, not their persona, comments, expressions or other settings.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const CONTROL = "@deepseek-ai/dsh-tool-subagent-control";

// 0.2.2 起宿主把 list_agents 并进 control 主入口，`./list-agents` 子路径出口被删。
// 子路径一删，配置里那条 row 就永远 start 不了 → preset 判 invalid → 会话创建失败，
// 前端只表现成「会话不可用」。这里在注册期把失效 row 摘掉；主入口已带该工具，
// 摘掉不会丢能力，改成指主入口反而会重复注册同名工具。
// 只按「子路径不可解析 + 宿主版本已合并」判定，不按单个版本号写死，
// 否则下一次升级（rc.2/0.3.x）会重演同一个故障。
export function listAgentsMerged(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version || ""));
  if (!m) return false;
  const [major, minor, patch] = m.slice(1).map(Number);
  return major > 0 || minor > 2 || (minor === 2 && patch >= 2);
}

// The 0.2.2 host moved list_agents into control.apply(). Use only the
// launching profile's dependency tree. Unknown layouts retain native errors.
export function adaptListAgents(definition, installAnchor) {
  if (!installAnchor) return definition;
  const require = createRequire(installAnchor);
  try {
    require.resolve(CONTROL + "/list-agents");
    return definition;
  } catch (error) {
    if (error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") return definition;
  }
  let manifest;
  try {
    manifest = require(CONTROL + "/package.json");
  } catch (error) {
    // An opaque package is not evidence that the tool moved. Let the
    // host resolve the original composition and report its own result.
    if (["ERR_PACKAGE_PATH_NOT_EXPORTED", "MODULE_NOT_FOUND"].includes(error.code)) return definition;
    throw error;
  }
  if (manifest.name !== CONTROL || !listAgentsMerged(manifest.version)) return definition;
  const adapt = rows => {
    const control = rows.filter(row => row.name === CONTROL);
    const hasProvider = control.length === 1 && [undefined, false].includes(control[0].disabled)
      && Object.keys(control[0]).every(key => ["id", "name", "disabled"].includes(key));
    return rows.filter(row => !(hasProvider && row.name === CONTROL + "/list-agents"
      && row.id === "tool-subagent-list-agents" && [false, undefined].includes(row.disabled)
      && Object.keys(row).every(key => ["id", "name", "disabled"].includes(key))))
      .map(row => row.group === true ? { ...row, config: adapt(row.config) } : row);
  };
  return { ...definition, plugins: adapt(definition.plugins) };
}

const SUBAGENT = "@deepseek-ai/dsh-tool-subagent";
const hash = (value) => createHash("sha256").update(value).digest("hex");

function toolName(row) {
  // 0.4.0 起 workflow / ralph 已从宿主删除，只有 subagent 行携带工具名。
  return row.name === SUBAGENT ? (row.config?.toolName ?? "subagent") : undefined;
}
function visit(rows, fn, parent = []) {
  for (const [i, row] of rows.entries()) {
    const at = [...parent, i];
    fn(row, at);
    if (row.group === true) visit(row.config, fn, [...at, "config"]);
  }
}
function rowAt(rows, at) {
  return at.reduce((value, key) => value[key], rows);
}

/** Build declarations without executing expressions or changing the input. */
export function migratePresetDefinition(definition) {
  const parent = structuredClone(definition);
  const policies = [];
  visit(parent.plugins, (row, at) => {
    if (row.name !== SUBAGENT || !Object.hasOwn(row.config ?? {}, "toolFilter"))
      return;
    const config = row.config;
    const filter = config.toolFilter;
    if (
      config.provider !== "spawn" ||
      config.agentPreset !== undefined ||
      config.allowedAgentPresets !== undefined
    )
      throw Error(
        `${definition.id}/${row.id}: legacy toolFilter requires an unambiguous spawn provider; configuration retained`,
      );
    if (
      !filter ||
      Object.keys(filter).some((key) => key !== "deny") ||
      !Array.isArray(filter.deny) ||
      filter.deny.some((value) => typeof value !== "string" || !value) ||
      new Set(filter.deny).size !== filter.deny.length
    )
      throw Error(
        `${definition.id}/${row.id}: unsupported legacy toolFilter; configuration retained`,
      );
    const names = new Set();
    visit(parent.plugins, (item) => {
      const name = toolName(item);
      if (name) names.add(name);
    });
    const unknown = filter.deny.filter((name) => !names.has(name));
    if (unknown.length)
      throw Error(
        `${definition.id}/${row.id}: cannot preserve toolFilter for ${unknown.join(", ")}; configuration retained`,
      );
    const childId = `${definition.id}-child-${hash(JSON.stringify({ at, deny: filter.deny })).slice(0, 10)}`;
    policies.push({
      at,
      childId,
      deny: [...filter.deny],
      rowId: row.id ?? at.join("."),
    });
  });
  // A child with another independently filtered spawn needs a policy graph,
  // not a guessed recursive reference. Refuse until that graph is supported.
  if (policies.length > 1)
    throw Error(
      `${definition.id}: multiple legacy child policies require explicit migration; configuration retained`,
    );
  if (!policies.length) return { definitions: [parent], policies };

  const policy = policies[0];
  const child = structuredClone(parent);
  child.id = policy.childId;
  child.name = `${definition.name ?? definition.id} · 子任务`;
  child.description = `兼容子预设：继承父预设提示词和设置，排除 ${policy.deny.join("、")}。主会话请选择 ${definition.name ?? definition.id}。`;
  child.order = (definition.order ?? 20) + 0.1;
  // Keep the child's spawn/depth settings; omitting agentPreset there means
  // inheritance, and avoids a self-referential read during eager registration.
  delete rowAt(child.plugins, policy.at).config.toolFilter;
  const filterRows = (rows) =>
    rows
      .filter((row) => !policy.deny.includes(toolName(row)))
      .map((row) => {
        if (row.group === true) row.config = filterRows(row.config);
        return row;
      });
  child.plugins = filterRows(child.plugins);
  const config = rowAt(parent.plugins, policy.at).config;
  delete config.toolFilter;
  config.agentPreset = child.id;
  return { definitions: [child, parent], policies };
}

/** Immutable, content-addressed backup, made before registering the migration.
 * A pre-existing partial/corrupt backup is an error, never silently accepted.
 */
export function backupPresetMigration({ home, dir, id, policies }) {
  if (!policies.length) return undefined;
  if (!home)
    throw Error(
      "Preset migration requires a writable DSH_HOME backup directory",
    );
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(id))
    throw Error("Invalid preset id for migration backup");
  const files = ["agent.cordis.yml", "preset.yml"].map((name) => ({
    name,
    bytes: fs.readFileSync(path.join(dir, name)),
  }));
  const digest = hash(
    Buffer.concat(
      files.flatMap((file) => [Buffer.from(file.name + "\0"), file.bytes]),
    ),
  );
  const base = path.join(home, "dsh-purge-community", "preset-migrations");
  const target = path.join(base, `${id}-${digest.slice(0, 16)}`);
  const validate = () => {
    for (const file of files)
      if (!fs.readFileSync(path.join(target, file.name)).equals(file.bytes))
        throw Error(`Preset backup mismatch: ${file.name}`);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(target, "manifest.json"), "utf8"),
    );
    if (manifest.digest !== digest)
      throw Error("Preset backup manifest mismatch");
  };
  if (fs.existsSync(target)) {
    validate();
    return target;
  }
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const staging = fs.mkdtempSync(path.join(base, ".staging-"));
  try {
    for (const file of files)
      fs.writeFileSync(path.join(staging, file.name), file.bytes, {
        mode: 0o600,
        flag: "wx",
      });
    fs.writeFileSync(
      path.join(staging, "manifest.json"),
      JSON.stringify(
        {
          schema: 1,
          id,
          digest,
          created: new Date().toISOString(),
          policies,
          files: files.map((file) => ({
            name: file.name,
            sha256: hash(file.bytes),
          })),
          sourceUnchanged: true,
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600, flag: "wx" },
    );
    fs.renameSync(staging, target);
    validate();
  } finally {
    removeTreeNoFollowSync(staging);
  }
  return target;
}

/** Register helpers before their parent; unwind all declarations on failure. */
export async function registerPresetDefinitions(registry, definitions) {
  const releases = [];
  try {
    for (const definition of definitions) {
      releases.push(await registry.register(definition));
      // register() may succeed with a broken record. Do not equate its disposer
      // with successful activation. resolve() audits the actual Loader tree.
      if (typeof registry.resolve === "function") {
        const state = await registry.resolve(definition.id);
        if (state.broken) throw Error(`${definition.id}: ${state.broken}`);
      }
    }
  } catch (error) {
    for (const release of releases.reverse()) await release();
    throw error;
  }
  let disposed = false;
  return async () => {
    if (disposed) return;
    disposed = true;
    for (const release of releases.reverse()) await release();
  };
}
