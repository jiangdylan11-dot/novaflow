function $(id) {
  return document.getElementById(id);
}

// Every native alert()/confirm() left the page unable to take typing on
// Windows (an input after 新建用户 stayed dead until a restart).
// Ask the main process to hand keyboard focus back as each one closes.
for (const name of ["alert", "confirm"]) {
  const nativeDialog = window[name].bind(window);
  window[name] = (...args) => {
    try {
      return nativeDialog(...args);
    } finally {
      window.adminAPI?.refocusWindow?.();
    }
  };
}

// Fill an optional summary element. The stat strips, count pills and topbar
// crumb are layout sugar: a missing id must never break the data render.
function setText(id, text) {
  const el = $(id);
  if (el) el.textContent = String(text ?? "-");
}

// Side drawers hold the "create" forms (new account, new compute node) so the
// tables keep the full page width. Opening one is plain show/hide; every
// input inside keeps its id, so the existing handlers work unchanged.
function openDrawer(id) {
  const overlay = $(id);
  if (!overlay) return;
  overlay.hidden = false;
  const first = overlay.querySelector("input:not([readonly]), select, textarea");
  setTimeout(() => { try { first?.focus(); } catch (_) {} }, 30);
}

function closeDrawer(overlay) {
  if (overlay) overlay.hidden = true;
}

function closeOpenDrawers() {
  let closed = false;
  document.querySelectorAll(".drawerOverlay").forEach((overlay) => {
    if (!overlay.hidden) {
      overlay.hidden = true;
      closed = true;
    }
  });
  return closed;
}

function toast(msg) {
  const el = $("toast");
  el.textContent = String(msg || "");
  el.classList.add("show");
  clearTimeout((toast)._t);
  (toast)._t = setTimeout(() => el.classList.remove("show"), 1800);
}

function safePathText(p) {
  const s = String(p || "");
  return s.length > 90 ? s.slice(0, 42) + "..." + s.slice(-42) : s;
}

let adminDataStatusLocked = false;
let userManagementState = {
  usersResult: null,
  creditsResult: null,
  users: [],
  credits: [],
  writable: false,
  createWritable: false,
  deleteWritable: false
};
let passwordEditState = {
  userId: "",
  accountLabel: ""
};

const USER_STATUS_OPTIONS = [
  ["active", "active"],
  ["disabled", "disabled"]
];

// users.plan decides where a user's work may run: 普通 (trial) only on the
// machine assigned to that account, 中级 (standard) also on 普通 pool
// nodes, 高级 (pro) on every pool node. Legacy team is the same as pro.
const USER_PLAN_OPTIONS = [
  ["trial", "普通（本人算力）"],
  ["standard", "中级（普通节点）"],
  ["pro", "高级（所有节点）"]
];

// gpu_workers.tier: 普通 nodes serve 中级 and 高级 accounts, 高级 nodes serve
// 高级 accounts only.
const GPU_WORKER_TIER_OPTIONS = [
  ["standard", "普通节点"],
  ["premium", "高级节点"]
];
const GPU_WORKER_TIER_TEXT = { standard: "普通节点", premium: "高级节点" };

function normalizeGpuWorkerTier(value) {
  return String(value || "").trim().toLowerCase() === "premium" ? "premium" : "standard";
}

function setGlobalStatus(text, tone, options = {}) {
  if (adminDataStatusLocked && !options.force) return;
  const el = $("globalStatus");
  if (!el) return;
  el.textContent = String(text || "");
  el.classList.remove("sourceSupabase", "sourceMock", "sourceError");
  if (tone) el.classList.add(tone);
}

function showModule(moduleName) {
  const requested = String(moduleName || "dashboard");
  const name = ["dashboard", "users", "ai-services", "compute"].includes(requested) ? requested : "dashboard";
  document.querySelectorAll(".moduleNavButton").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-module") === name);
  });
  document.querySelectorAll(".modulePanel").forEach((el) => {
    el.classList.toggle("active", el.id === `module-${name}`);
  });
  const activeNav = document.querySelector(`.moduleNavButton[data-module="${name}"]`);
  if (activeNav) setText("topbarModuleName", activeNav.textContent.trim());
  if (["dashboard", "ai-services"].includes(name)) {
    void loadAdminData();
  }
  if (name === "compute") {
    void loadComputeData();
  }
}

function setDataBadge(id, result, fallbackText) {
  const el = $(id);
  if (!el) return;
  el.classList.remove("sourceSupabase", "sourceMock", "sourceError", "skeletonPill");
  if (typeof result === "string") {
    if (result === "loading") {
      el.textContent = "";
      el.classList.add("skeletonPill");
    } else {
      el.textContent = result;
    }
    return;
  }
  if (!result) {
    el.textContent = fallbackText || "";
    if (!fallbackText) el.classList.add("skeletonPill");
    return;
  }
  if (result.status === "error") {
    el.textContent = "Supabase Error";
    el.classList.add("sourceError");
    return;
  }
  if (result.source === "supabase") {
    el.textContent = "Supabase";
    el.classList.add("sourceSupabase");
  } else {
    el.textContent = result.source === "disabled" ? "暂无日志" : "未配置";
    el.classList.add("sourceMock");
  }
}

function formatDateTime(value) {
  const s = String(value || "").trim();
  if (!s) return "-";
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return s.replace("T", " ").replace(/\.\d+Z$/, "Z");
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value ?? "-");
  return new Intl.NumberFormat("en-US").format(n);
}

function formatCreditAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value ?? "-");
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6
  }).format(n);
}

function formatProviderBalance(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6
  }).format(n);
}

function formatProviderBalanceInput(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return n.toFixed(6).replace(/(?:\.0+|(?:(\.\d*?)0+))$/, "$1");
}

function shortHash(value) {
  const s = String(value || "").trim();
  return s ? s.slice(0, 12) : "-";
}

function durationText(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "-";
  return n >= 1000 ? `${Math.round(n / 1000)}s` : `${n}ms`;
}

function statusClass(value) {
  const s = String(value || "").toLowerCase();
  if (["active", "enabled", "success", "normal", "bound", "connected", "configured"].includes(s)) return "active";
  if (["disabled", "banned"].includes(s)) return "disabled";
  if (["failed", "error"].includes(s)) return "error";
  if (["queued", "running", "low", "expired", "pending", "not configured", "not_configured", "unsupported"].includes(s)) return "expired";
  return "";
}

function statusBadge(value, fallback) {
  const badge = document.createElement("span");
  const text = String(value || fallback || "-");
  badge.className = `badge ${statusClass(text)}`;
  badge.textContent = text;
  return badge;
}

function textCell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = String(text ?? "-");
  return td;
}

function nodeCell(node) {
  const td = document.createElement("td");
  td.appendChild(node);
  return td;
}

function replaceRows(tbodyId, rows, colSpan, emptyText) {
  const body = $(tbodyId);
  if (!body) return;
  body.replaceChildren();
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = colSpan;
    td.className = "emptyTableCell";
    const wrap = document.createElement("div");
    wrap.className = "tableEmpty";
    const title = document.createElement("div");
    title.className = "emptyTitle";
    title.textContent = emptyText || "暂无数据";
    const hint = document.createElement("div");
    hint.className = "emptyText";
    hint.textContent = String(emptyText || "").startsWith("Supabase Error")
      ? "请检查 Supabase 配置或刷新列表"
      : "点击左侧创建或者刷新列表";
    wrap.appendChild(title);
    wrap.appendChild(hint);
    td.appendChild(wrap);
    tr.appendChild(td);
    body.appendChild(tr);
    return;
  }
  rows.forEach((row) => body.appendChild(row));
}

function isErrorResult(result) {
  return result?.status === "error";
}

function isUnconfiguredResult(result) {
  return Boolean(result) && result.configured === false && result.status !== "error" && result.source !== "supabase";
}

const UNCONFIGURED_TEXT = "Supabase 未配置。请设置 NOVAFLOW_SUPABASE_URL 与 Service Role 后刷新。";

function resultErrorText(result) {
  return result?.error || "Supabase Error";
}

function hasSupabaseResult(results) {
  return results.some((item) => item?.source === "supabase" && item?.status !== "error");
}

function hasErrorResult(results) {
  return results.some(isErrorResult);
}

function setAdminDataSourceStatus(results) {
  const list = Array.isArray(results) ? results : [];
  adminDataStatusLocked = true;
  if (hasErrorResult(list)) {
    setGlobalStatus("● Supabase Error", "sourceError", { force: true });
  } else if (hasSupabaseResult(list)) {
    setGlobalStatus("● Supabase Connected", "sourceSupabase", { force: true });
  } else {
    setGlobalStatus("● 未配置", "sourceMock", { force: true });
  }
}

function isToday(value) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
}

function renderSettingRows(containerId, entries, emptyText) {
  const container = $(containerId);
  if (!container) return;
  container.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "emptyState";
    const title = document.createElement("div");
    title.className = "emptyTitle";
    title.textContent = emptyText || "暂无数据";
    const hint = document.createElement("div");
    hint.className = "emptyText";
    hint.textContent = String(emptyText || "").startsWith("Supabase Error")
      ? "请检查 Supabase 配置或刷新列表"
      : "点击左侧创建或者刷新列表";
    empty.appendChild(title);
    empty.appendChild(hint);
    container.appendChild(empty);
    return;
  }
  entries.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "settingRow";
    const label = document.createElement("span");
    label.textContent = String(entry.label || entry.key || "-");
    const value = document.createElement("strong");
    value.textContent = String(entry.value ?? "-");
    row.appendChild(label);
    row.appendChild(value);
    container.appendChild(row);
  });
}

function displayNameByUserId(userMap, userId, fallback) {
  const user = userMap.get(String(userId || ""));
  return fallback || userAccountLabel(user) || user?.display_name || String(userId || "-");
}

function normalizeUserStatusValue(value) {
  const s = String(value || "active").trim().toLowerCase();
  return USER_STATUS_OPTIONS.some(([key]) => key === s) ? s : "active";
}

function normalizeUserPlanValue(value) {
  const s = String(value || "trial").trim().toLowerCase();
  if (s === "team") return "pro";
  return USER_PLAN_OPTIONS.some(([key]) => key === s) ? s : "trial";
}

function userDisplayName(user) {
  return user?.display_name || userAccountLabel(user) || user?.id || "-";
}

function accountNameFromEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  const suffix = "@accounts.novaflow.local";
  if (!email.endsWith(suffix)) return email;
  const local = email.slice(0, -suffix.length);
  const prefix = "acct_";
  if (!local.startsWith(prefix)) return local;
  try {
    const base64 = local.slice(prefix.length).replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const account = new TextDecoder().decode(bytes) || "";
    return /^[a-z0-9._-]{2,64}$/.test(account) ? account : email;
  } catch {
    return email;
  }
}

function userAccountLabel(user) {
  return user?.account || accountNameFromEmail(user?.email) || "";
}

function normalizeAccountInput(value) {
  return String(value || "").trim().toLowerCase();
}

function createTableSelect(options, value, disabled, fieldName) {
  const select = document.createElement("select");
  select.className = "tableSelect";
  select.dataset.field = fieldName;
  select.disabled = Boolean(disabled);
  options.forEach(([key, label]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = label;
    if (fieldName === "plan") option.className = `plan-${key}`;
    select.appendChild(option);
  });
  select.value = value;
  if (fieldName === "plan") {
    const updateTone = () => { select.dataset.plan = normalizeUserPlanValue(select.value); };
    updateTone();
    select.addEventListener("change", updateTone);
  }
  return select;
}

function userMaxSessions(user) {
  const count = Number(user?.max_sessions);
  return Number.isInteger(count) && count >= 1 ? count : 1;
}

// expires_at (ISO) -> the YYYY-MM-DD a date input shows, on this computer's clock.
function localDateInputValue(iso) {
  const time = Date.parse(String(iso || ""));
  if (!Number.isFinite(time)) return "";
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isUserExpired(user) {
  const time = Date.parse(String(user?.expires_at || ""));
  return Number.isFinite(time) && time <= Date.now();
}

function userManagementWritable(result) {
  return result?.source === "supabase" && result?.status !== "error";
}

function searchableUserText(user) {
  return [
    user?.id,
    userAccountLabel(user),
    user?.email,
    user?.display_name,
    user?.name
  ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
}

async function loadAdminDataset(apiName, badgeId) {
  setDataBadge(badgeId, "loading");
  const api = window.adminAPI?.[apiName];
  if (typeof api !== "function") throw new Error(`${apiName}_missing`);
  const res = await api();
  if (!res?.ok) {
    const result = {
      source: "supabase",
      status: "error",
      configured: true,
      records: [],
      error: `Supabase Error: ${String(res?.error || "unknown")}`,
      durationMs: 0
    };
    setDataBadge(badgeId, result);
    return result;
  }
  setDataBadge(badgeId, res.result);
  return res.result || { source: "mock", records: [] };
}

async function verifyDeletedUserGone(userId) {
  const res = await window.adminAPI.getAdminUsers();
  if (!res?.ok) throw new Error(String(res?.error || "用户删除后刷新用户列表失败"));
  const records = res?.result?.records || [];
  const stillExists = records.some((item) => String(item?.id || "") === String(userId || ""));
  if (stillExists) {
    throw new Error("删除请求已返回成功，但刷新后仍能看到该用户；请检查 Supabase Service Role 权限。");
  }
}

function verifyPasswordResetResult(result) {
  if (!result?.auth?.passwordReset) {
    throw new Error("重置请求未返回 Supabase Auth 密码更新确认。");
  }
}

async function loadAdminProviderStatus(apiName) {
  const api = window.adminAPI?.[apiName];
  if (typeof api !== "function") {
    return {
      source: "provider",
      status: "error",
      configured: false,
      error: `${apiName}_missing`
    };
  }
  const res = await api();
  if (!res?.ok) {
    return {
      source: "provider",
      status: "error",
      configured: true,
      connected: false,
      accountStatus: "unknown",
      balance: { text: "读取失败", supported: false },
      error: String(res?.error || "读取失败")
    };
  }
  return res.result || { source: "provider", status: "mock", configured: false };
}

function systemSettingEntry(record) {
  const value = record?.value && typeof record.value === "object" ? record.value : {};
  return {
    key: record?.key || "",
    label: value.label || record?.key || "",
    value: value.value ?? record?.value ?? ""
  };
}

function findSettingRecord(settingsResult, key) {
  return (settingsResult?.records || []).find((record) => String(record?.key || "") === key) || null;
}

function renderUsers(usersResult, creditsResult) {
  const updateWritable = userManagementWritable(usersResult);
  const createWritable = updateWritable && userManagementWritable(creditsResult);
  userManagementState = {
    usersResult,
    creditsResult,
    users: usersResult?.records || [],
    credits: creditsResult?.records || [],
    writable: updateWritable,
    createWritable,
    deleteWritable: updateWritable
  };
  const createButton = $("createAdminUser");
  const createStatus = $("createUserStatus");
  if (createButton) createButton.disabled = !userManagementState.createWritable;
  if (createStatus) {
    createStatus.textContent = userManagementState.createWritable
      ? "Supabase 可写"
      : updateWritable ? "开户需积分表正常"
      : usersResult?.status === "error" ? "Supabase Error" : "未配置，不能写入";
  }

  if (isErrorResult(usersResult) || isUnconfiguredResult(usersResult)) {
    ["usersStatTotal", "usersStatActive", "usersStatDisabled", "usersStatStandard", "usersStatPro", "usersStatCredits"].forEach((id) => setText(id, "—"));
    replaceRows("usersTableBody", [], 8, isErrorResult(usersResult) ? resultErrorText(usersResult) : UNCONFIGURED_TEXT);
    return;
  }
  const creditMap = new Map((creditsResult?.records || []).map((item) => [String(item.user_id || ""), item]));
  const filter = String($("userSearchInput")?.value || "").trim().toLowerCase();
  const sourceRows = (usersResult.records || []).filter((user) => {
    if (!filter) return true;
    return [
      user.id,
      userAccountLabel(user),
      user.email,
      user.display_name,
      user.status
    ].some((value) => String(value || "").toLowerCase().includes(filter));
  });

  const allUsers = usersResult.records || [];
  const activeCount = allUsers.filter((user) => normalizeUserStatusValue(user.status) === "active").length;
  const proCount = allUsers.filter((user) => normalizeUserPlanValue(user.plan) === "pro").length;
  const standardCount = allUsers.filter((user) => normalizeUserPlanValue(user.plan) === "standard").length;
  const creditTotal = allUsers.reduce((sum, user) => {
    const credit = creditMap.get(String(user.id || ""));
    return sum + (Number(user.current_credits ?? credit?.balance ?? 0) || 0);
  }, 0);
  setText("usersStatTotal", formatNumber(allUsers.length));
  setText("usersStatActive", formatNumber(activeCount));
  setText("usersStatDisabled", formatNumber(allUsers.length - activeCount));
  setText("usersStatPro", formatNumber(proCount));
  setText("usersStatStandard", formatNumber(standardCount));
  setText("usersStatCredits", formatCreditAmount(creditTotal));
  setText("usersCount", filter ? `匹配 ${sourceRows.length} / ${allUsers.length}` : `共 ${allUsers.length} 个`);

  const rows = sourceRows.map((user) => {
    const credit = creditMap.get(String(user.id || ""));
    const tr = document.createElement("tr");
    const accountLabel = userAccountLabel(user);
    tr.appendChild(textCell(accountLabel || userDisplayName(user), "monoCell"));
    tr.appendChild(textCell(formatDateTime(user.created_at)));

    const balance = Number(user.current_credits ?? credit?.balance ?? 0) || 0;
    const creditCell = textCell(formatCreditAmount(balance));
    creditCell.classList.toggle("creditZero", balance === 0);
    const creditActions = document.createElement("div");
    creditActions.className = "userCreditActions";
    const adjustButton = document.createElement("button");
    adjustButton.type = "button";
    adjustButton.className = "btn secondary";
    adjustButton.textContent = "调整";
    adjustButton.disabled = !userManagementState.createWritable;
    adjustButton.addEventListener("click", () => selectMemberForAdjust(user.id));
    creditActions.append(...creditCell.childNodes, adjustButton);
    creditCell.appendChild(creditActions);
    tr.appendChild(creditCell);

    const planSelect = createTableSelect(
      USER_PLAN_OPTIONS,
      normalizeUserPlanValue(user.plan),
      !userManagementState.writable,
      "plan"
    );
    const planCell = document.createElement("td");
    planCell.appendChild(planSelect);
    tr.appendChild(planCell);

    const statusSelect = createTableSelect(
      USER_STATUS_OPTIONS,
      normalizeUserStatusValue(user.status),
      !userManagementState.writable,
      "status"
    );
    tr.appendChild(nodeCell(statusSelect));

    const sessionsInput = document.createElement("input");
    sessionsInput.type = "number";
    sessionsInput.min = "1";
    sessionsInput.max = "99";
    sessionsInput.step = "1";
    sessionsInput.className = "tableInput sessions";
    sessionsInput.dataset.field = "maxSessions";
    sessionsInput.value = String(userMaxSessions(user));
    sessionsInput.title = "同一账号最多同时登录几处，超出时挤掉最早登录的";
    sessionsInput.disabled = !userManagementState.writable;
    tr.appendChild(nodeCell(sessionsInput));

    const expiryInput = document.createElement("input");
    expiryInput.type = "date";
    expiryInput.className = "tableInput expiry";
    expiryInput.dataset.field = "expiresAt";
    expiryInput.value = localDateInputValue(user.expires_at);
    const expired = isUserExpired(user);
    expiryInput.classList.toggle("expired", expired);
    expiryInput.title = expired ? "已到期；留空 = 永久" : "到这一天结束；留空 = 永久";
    expiryInput.disabled = !userManagementState.writable;
    tr.appendChild(nodeCell(expiryInput));

    const actionWrap = document.createElement("div");
    actionWrap.className = "tableActions";
    const ledgerButton = document.createElement("button");
    ledgerButton.type = "button";
    ledgerButton.className = "btn secondary";
    ledgerButton.textContent = "流水";
    ledgerButton.title = "查看该用户的积分流水";
    ledgerButton.addEventListener("click", () => openUserLedger(user));
    actionWrap.appendChild(ledgerButton);
    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "btn secondary";
    saveButton.textContent = "保存";
    saveButton.disabled = !userManagementState.writable;
    saveButton.dataset.userId = String(user.id || "");
    saveButton.addEventListener("click", async () => {
      await saveUserRow(saveButton);
    });

    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "btn secondary";
    resetButton.textContent = "修改密码";
    resetButton.disabled = !userManagementState.writable;
    resetButton.dataset.userId = String(user.id || "");
    resetButton.addEventListener("click", async () => {
      await resetUserPassword(resetButton);
    });
    actionWrap.appendChild(resetButton);

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "btn danger";
    deleteButton.textContent = "删除";
    deleteButton.disabled = !userManagementState.deleteWritable;
    deleteButton.dataset.userId = String(user.id || "");
    deleteButton.addEventListener("click", async () => {
      await deleteUserRow(deleteButton);
    });
    actionWrap.append(saveButton, deleteButton);

    tr.appendChild(nodeCell(actionWrap));
    return tr;
  });
    replaceRows("usersTableBody", rows, 8, filter ? "没有匹配的用户" : "暂无用户数据");
}

let memberState = { users: [], credits: [], writable: false };
let memberAdjust = { userId: "", mode: "set" };

function syncCreditAdjustment(usersResult, creditsResult) {
  memberState = {
    users: usersResult?.records || [],
    credits: creditsResult?.records || [],
    writable: userManagementWritable(usersResult) && userManagementWritable(creditsResult)
  };
  renderMemberAdjust();
}

function memberAdjustUser() {
  return memberState.users.find((user) => String(user.id || "") === memberAdjust.userId) || null;
}

function memberAdjustBalance() {
  const user = memberAdjustUser();
  if (!user) return null;
  const credit = memberState.credits.find((item) => String(item.user_id || "") === memberAdjust.userId);
  return Number(user.current_credits ?? credit?.balance ?? 0) || 0;
}

function selectMemberForAdjust(userId) {
  memberAdjust.userId = String(userId || "");
  $("memberAdjustReason").value = "";
  $("memberAdjustNote").value = "";
  $("memberAdjustValue").value = "";
  setText("memberAdjustStatus", "");
  openDataDialog("memberAdjustDialog");
  renderMemberAdjust({ prefill: true });
  const input = $("memberAdjustValue");
  if (input && !input.disabled) {
    input.focus();
    input.select();
  }
}

function renderMemberAdjust({ prefill = false } = {}) {
  const target = $("memberAdjustTarget");
  const label = $("memberAdjustLabel");
  const hint = $("memberAdjustHint");
  const input = $("memberAdjustValue");
  const reason = $("memberAdjustReason");
  const note = $("memberAdjustNote");
  const mode = $("memberAdjustMode");
  const submit = $("memberAdjustSubmit");
  if (!target || !label || !hint || !input || !submit) return;
  const kind = mode?.value === "add" || mode?.value === "deduct" ? mode.value : "set";
  memberAdjust.mode = kind;
  label.textContent = kind === "add" ? "充值积分" : kind === "deduct" ? "扣减积分" : "新的积分余额";
  const user = memberAdjustUser();
  const balance = memberAdjustBalance();
  const enabled = Boolean(user) && memberState.writable && balance != null;
  input.disabled = !enabled;
  if (reason) reason.disabled = !enabled;
  if (note) note.disabled = !enabled;
  if (mode) mode.disabled = !enabled;
  submit.disabled = !enabled;
  if (!user || balance == null) {
    target.textContent = "请在用户列表点「调整」选择用户";
    hint.textContent = "";
    input.value = "";
    setText("memberAdjustStatus", "");
    return;
  }
  target.textContent = `用户：${userAccountLabel(user) || userDisplayName(user)}`;
  hint.textContent = `当前积分 ${formatCreditAmount(balance)}`;
  if (prefill && kind === "set") input.value = String(balance);
  setText("memberAdjustStatus", memberState.writable ? "" : "Supabase 未配置，不能写入");
}

async function submitMemberAdjust() {
  const status = $("memberAdjustStatus");
  const input = $("memberAdjustValue");
  const user = memberAdjustUser();
  const balance = memberAdjustBalance();
  if (!user || balance == null) {
    alert("请先在列表里点「调整」选择用户");
    return;
  }
  if (!memberState.writable) {
    alert("当前不是 Supabase 可写数据，不能写入。");
    return;
  }
  const mode = $("memberAdjustMode")?.value === "add" || $("memberAdjustMode")?.value === "deduct" ? $("memberAdjustMode").value : "set";
  const value = Number(input?.value);
  const reason = String($("memberAdjustReason")?.value || "").trim();
  const note = String($("memberAdjustNote")?.value || "").trim();
  if (input?.value === "" || !Number.isInteger(value) || value < 0 || (mode !== "set" && value <= 0)) {
    alert(mode === "set" ? "请输入大于等于 0 的整数" : "请输入大于 0 的整数");
    return;
  }
  if (!reason || reason.length > 200) {
    alert("请填写不超过 200 字的调整原因");
    return;
  }
  const who = userAccountLabel(user) || userDisplayName(user);
  const delta = mode === "set" ? value - balance : mode === "deduct" ? -value : value;
  const after = balance + delta;
  if (after < 0) {
    alert("扣减后积分不能小于 0");
    return;
  }
  if (delta === 0) {
    toast("数值没有变化");
    return;
  }
  const confirmed = confirm(`确定${mode === "add" ? "充值" : mode === "deduct" ? "扣减" : "把余额设为"} ${formatCreditAmount(mode === "set" ? value : value)}？\n${who}：${formatCreditAmount(balance)} → ${formatCreditAmount(after)}\n原因：${reason}`);
  if (!confirmed) return;

  if (status) status.textContent = "写入中...";
  try {
    const res = await window.adminAPI.adjustAdminUserCredits({
      userId: user.id,
      mode,
      amount: value,
      feature: reason,
      reason,
      note
    });
    const result = res?.result || {};
    if (!res?.ok || result.status === "error" || result.ok === false) {
      if (status) status.textContent = "写入失败";
      alert(result.error || res?.error || "写入失败");
      return;
    }
    const afterBalance = result.adjustment?.afterBalance ?? result.adjustment?.after_balance ?? after;
    if (status) status.textContent = `已写入：${formatCreditAmount(balance)} → ${formatCreditAmount(afterBalance)}`;
    toast(`${who} 的积分已更新`);
    await loadAdminData();
    if (status) status.textContent = `已写入：${formatCreditAmount(balance)} → ${formatCreditAmount(afterBalance)}`;
  } catch (err) {
    if (status) status.textContent = "写入失败";
    alert(`写入失败：${String(err?.message || err)}`);
  }
}

function isRunningHubProvider(provider) {
  return String(provider?.provider_key || "").toLowerCase() === "runninghub";
}

function ensureCoreAiProviders(providers) {
  const list = (Array.isArray(providers) ? providers : []).filter(isRunningHubProvider);
  if (!list.length) {
    list.push({ id: "provider-runninghub-ui", name: "RunningHub", provider_key: "runninghub", status: "disabled", billing_multiplier: null });
  }
  return list;
}

function renderProviderRuntimeConfigControls(_comfyStatus, _grokStatus, runninghubStatus) {
  const status = $("providerRuntimeConfigStatus");

  const runninghubFields = {
    BaseUrl: runninghubStatus?.baseUrl || "https://www.runninghub.cn",
    LlmBaseUrl: runninghubStatus?.llmBaseUrl || "https://llm.runninghub.ai/v1",
    LlmModel: runninghubStatus?.llmModel || "xai/grok-4.7",
    GptImageEndpoint: runninghubStatus?.gptImageEndpoint || ""
  };
  for (const [field, value] of Object.entries(runninghubFields)) {
    if ($(`runninghubRuntime${field}`)) $(`runninghubRuntime${field}`).value = value;
  }
  if ($("runninghubRuntimeApiKey")) $("runninghubRuntimeApiKey").value = "";
  if ($("runninghubRuntimeClearKey")) $("runninghubRuntimeClearKey").checked = false;
  if ($("runninghubRuntimeConfigHint")) $("runninghubRuntimeConfigHint").textContent = runninghubStatus?.configured ? "当前 Key 已配置" : "当前 Key 未配置";

  if (status) status.textContent = runninghubStatus?.serverSync?.synced ? "本机与服务器配置一致" : runninghubStatus?.serverSync?.error || "本机与服务器配置不一致，请重新保存";
}

function renderRunningHubProviderHealth(status) {
  const connection = !status?.configured ? "未配置 Key" : status?.connected ? "账户连接正常" : status?.checked ? "检测失败" : "已配置，尚未检测";
  setText("dashboardRhConnection", connection);
  renderSettingRows("runninghubProviderHealthRows", [
    { label: "生成 API 地址", value: status?.baseUrl || "https://www.runninghub.cn" },
    { label: "连接状态", value: connection },
    { label: "国内站余额", value: status?.balance?.text ? `国内站 ${status.balance.text}` : "未检测" },
    { label: "当前运行任务数", value: status?.currentTaskCounts == null ? "-" : String(status.currentTaskCounts) },
    { label: "上次检测时间", value: status?.checkedAt ? formatDateTime(status.checkedAt) : "尚未检测" },
    { label: "在线语言模型", value: status?.llmModel || "xai/grok-4.7" },
    { label: "检测耗时", value: durationText(status?.durationMs) },
    { label: "错误提示", value: status?.error || "-" }
  ], "尚未检测");
}

function runningHubProviderRow(provider, status) {
  const tr = document.createElement("tr");
  tr.appendChild(textCell(provider.name || "RunningHub"));
  tr.appendChild(textCell(status?.configured ? "已配置（不回显）" : "未配置"));
  const badge = document.createElement("span");
  badge.className = "badge " + (status?.connected ? "active" : status?.checked ? "error" : "disabled");
  badge.textContent = status?.connected ? "已连接" : status?.checked ? "检测失败" : status?.configured ? "已配置" : "未配置";
  badge.title = status?.error || (status?.checked ? "只读账户检测；模型调用未验证" : "尚未检测账户");
  tr.appendChild(nodeCell(badge));
  tr.appendChild(textCell(status?.connected ? "账户可用" : status?.checked ? "检测失败" : "尚未检测"));
  const usd = status?.balance?.money == null ? null : formatUsdAmount(status.balance.money);
  const currency = String(status?.balance?.currency || "").toUpperCase();
  tr.appendChild(textCell(!status?.checked ? "未检测" : usd && (currency === "" || currency === "USD") ? `${usd} USD` : "未检测"));
  return tr;
}

function renderAiServices(providersResult, _settingsResult, _comfyStatus, _grokStatus, runninghubStatus) {
  renderRunningHubProviderHealth(runninghubStatus);
  if (isErrorResult(providersResult)) {
    replaceRows("aiProvidersTableBody", [], 5, resultErrorText(providersResult));
    return;
  }
  const providerRows = ensureCoreAiProviders(providersResult.records || []).map((provider) => runningHubProviderRow(provider, runninghubStatus));
  replaceRows("aiProvidersTableBody", providerRows, 5, "暂无 Provider 数据");
}

const WEB_TASK_STATUS_TEXT = {
  created: "已创建",
  queued: "排队中",
  assigned: "已分配",
  uploading: "上传中",
  processing: "生成中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
  expired: "已过期"
};

let dashboardActivityTab = "ledger";
let dashboardSnapshot = null;
let rhRefreshLockedUntil = 0;
let profitEstimateSettings = null;
let profitEstimateLoadError = false;

function profitReferenceUsd(settings) {
  const positive = (value) => {
    if (value == null || typeof value === "boolean" || typeof value === "object" || String(value).trim() === "") return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  };
  const usd = positive(settings?.credit_price_usd);
  if (usd != null) return usd;
  const cny = positive(settings?.credit_price_cny), exchange = positive(settings?.usd_cny);
  return cny != null && exchange != null ? cny / exchange : null;
}

// Only a reference calculation: no payment, gifted-credit, historical-price,
// tax or operating-expense attribution is available in the ledger.
function estimatedLedgerMargin(row, settings = profitEstimateSettings) {
  const numeric = (value) => value == null || typeof value === "boolean" || typeof value === "object" || String(value).trim() === "" ? NaN : Number(value);
  const price = profitReferenceUsd(settings);
  const credits = numeric(row?.settled_credits), costUsd = numeric(row?.rh_cost_usd);
  const feature = String(row?.feature || "").toLowerCase();
  const currency = String(row?.rh_cost_currency || "USD").toUpperCase();
  if (row?.status !== "settled" || !feature || feature === "admin_adjust" || feature === "quota_migration" || feature === "local" || /^local[_-]/.test(feature)
      || !(Number.isFinite(price) && price > 0)
      || !(Number.isFinite(credits) && credits > 0 && Number.isFinite(costUsd) && costUsd >= 0) || currency !== "USD") return null;
  const income = credits * price, cost = costUsd, margin = income - cost;
  return [income, cost, margin].every(Number.isFinite) ? { income, cost, margin } : null;
}

function estimatedUsdCell(value) {
  const cell = textCell(value == null ? "—" : `$${value.toFixed(4)}`);
  cell.classList.add("num");
  cell.title = "按当前参考售价估算；赠分、历史价格、手续费及其他费用未计入，RH 成本可能是估算。";
  return cell;
}

function formatLedgerCostUsd(value) {
  if (value == null || typeof value === "boolean" || typeof value === "object" || String(value).trim() === "") return "—";
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount.toFixed(4) : "—";
}

function formatUsdAmount(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function activityStamp(value) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return { text: "-", title: "" };
  const pad = (n) => String(n).padStart(2, "0");
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const text = sameYear
    ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
  return { text, title: `${formatDateTime(value)}:${pad(d.getSeconds())}` };
}

function ledgerStatusBadge(status) {
  const badge = document.createElement("span");
  const key = String(status || "");
  if (key === "settled") {
    badge.className = "badge active";
    badge.textContent = "已扣费";
  } else if (key === "released") {
    badge.className = "badge";
    badge.textContent = "已释放";
  } else if (key === "reserved") {
    badge.className = "badge info";
    badge.textContent = "预留";
  } else {
    badge.className = "badge";
    badge.textContent = key || "-";
  }
  return badge;
}

function ledgerCreditNode(row) {
  const span = document.createElement("span");
  const status = String(row?.status || "");
  const details = row?.pricing_details && typeof row.pricing_details === "object" ? row.pricing_details : {};
  const delta = Number(details.delta);
  if (status === "released") {
    span.className = "creditMuted";
    span.textContent = "0";
    return span;
  }
  if (status === "reserved") {
    span.className = "creditMuted";
    span.textContent = formatCreditAmount(row.estimated_credits ?? 0);
    return span;
  }
  const amount = Number(row.settled_credits ?? 0) || 0;
  const signed = Number.isFinite(delta) && details.mode ? delta : -Math.abs(amount);
  span.className = signed > 0 ? "creditPlus" : signed < 0 ? "creditMinus" : "creditMuted";
  span.textContent = signed > 0 ? `+${formatCreditAmount(signed)}` : signed < 0 ? `−${formatCreditAmount(Math.abs(signed))}` : "0";
  return span;
}

function setCountPill(id, count) {
  const el = $(id);
  if (!el) return;
  el.textContent = count > 0 ? String(count) : "";
}

function renderDashboardRecentActivity() {
  const container = $("dashboardRecentActivity");
  if (!container) return;
  container.replaceChildren();
  const data = dashboardSnapshot || {};
  const empty = (title, hint) => {
    const wrap = document.createElement("div");
    wrap.className = "emptyState";
    wrap.appendChild(Object.assign(document.createElement("div"), { className: "emptyTitle", textContent: title }));
    wrap.appendChild(Object.assign(document.createElement("div"), { className: "emptyText", textContent: hint }));
    container.appendChild(wrap);
  };
  document.querySelectorAll("[data-activity-tab]").forEach((button) => {
    button.classList.toggle("active", button.getAttribute("data-activity-tab") === dashboardActivityTab);
  });

  if (dashboardActivityTab === "tasks") {
    const usageResult = data.usage;
    if (isUnconfiguredResult(usageResult)) {
      empty("Supabase 未配置", UNCONFIGURED_TEXT);
      setCountPill("dashboardTaskCount", 0);
      return;
    }
    if (isErrorResult(usageResult)) {
      empty("算力任务读取失败", "请检查 Supabase 配置或刷新列表");
      setCountPill("dashboardTaskCount", 0);
      return;
    }
    const userById = new Map((data.users?.records || []).map((user) => [String(user.id || ""), user]));
    const workerById = new Map((data.workers?.records || []).map((worker) => [String(worker.id || ""), worker]));
    const tasks = (Array.isArray(usageResult?.records) ? usageResult.records : []).slice(0, 20);
    setCountPill("dashboardTaskCount", tasks.length);
    if (!tasks.length) {
      empty("暂无算力任务", "有用户在算力节点上生成后会显示在这里");
      return;
    }
    const table = document.createElement("table");
    table.className = "dataTable activityTable";
    table.innerHTML = "<thead><tr><th>时间</th><th>用户</th><th>节点</th><th>状态</th></tr></thead>";
    const body = document.createElement("tbody");
    tasks.forEach((task) => {
      const user = userById.get(String(task.user_id || ""));
      const worker = workerById.get(String(task.assigned_worker_id || ""));
      const stamp = activityStamp(task.completed_at || task.created_at || "");
      const tr = document.createElement("tr");
      const time = textCell(stamp.text);
      time.title = stamp.title;
      tr.appendChild(time);
      tr.appendChild(textCell(userAccountLabel(user) || user?.display_name || task.user_account || "-"));
      tr.appendChild(textCell(task.worker_name || worker?.worker_name || computeHistoryNode(task)));
      const badge = document.createElement("span");
      const status = String(task.status || "");
      badge.className = "badge " + (status === "completed" ? "active" : status === "failed" ? "error" : "info");
      badge.textContent = WEB_TASK_STATUS_TEXT[status] || status || "-";
      tr.appendChild(nodeCell(badge));
      body.appendChild(tr);
    });
    table.appendChild(body);
    container.appendChild(table);
    return;
  }

  const ledger = data.ledger;
  if (isUnconfiguredResult(ledger)) {
    empty("Supabase 未配置", UNCONFIGURED_TEXT);
    setCountPill("dashboardLedgerCount", 0);
    return;
  }
  if (ledger?.error) {
    empty("积分流水读取失败", "请刷新数据或打开完整流水");
    setCountPill("dashboardLedgerCount", 0);
    return;
  }
  const rows = (Array.isArray(ledger?.records) ? ledger.records : []).filter((row) => row.status === "settled").slice(0, 20);
  setCountPill("dashboardLedgerCount", rows.length);
  if (!rows.length) {
    empty("暂无已结算积分记录", "实际发生积分变动后显示在这里");
    return;
  }
  const estimates = rows.map((row) => estimatedLedgerMargin(row)).filter(Boolean);
  const recentMargin = document.createElement("div");
  recentMargin.className = "cardHint";
  const total = estimates.reduce((sum, item) => sum + item.margin, 0);
  const amount = estimates.length && Number.isFinite(total) ? `$${total.toFixed(4)}` : "—";
  recentMargin.textContent = `最近流水预估毛利：${amount}（可计算 ${estimates.length} / 显示 ${rows.length} 条）`;
  recentMargin.title = "仅统计下方显示的流水，按当前参考售价估算；赠分、历史售价、手续费及其他费用未计入，不是净利润。";
  container.appendChild(recentMargin);
  if (!profitReferenceUsd(profitEstimateSettings)) {
    const hint = document.createElement("div");
    hint.className = "cardHint";
    hint.textContent = profitEstimateLoadError ? "毛利参数读取失败，请刷新数据。" : "未设置积分参考售价，无法估算收入和毛利。";
    if (!profitEstimateLoadError) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn";
      button.textContent = "设置积分售价";
      button.addEventListener("click", () => {
        showModule("ai-services");
        requestAnimationFrame(() => $("profitCreditPriceUsd")?.scrollIntoView({block: "center"}));
      });
      hint.appendChild(button);
    }
    container.appendChild(hint);
  }
  const table = document.createElement("table");
  table.className = "dataTable activityTable";
  table.innerHTML = "<thead><tr><th>时间</th><th>用户</th><th>功能</th><th>模型</th><th>状态</th><th class=\"num\">积分</th><th class=\"num\">估算 RH 成本（美元）</th><th class=\"num\">参考收入（美元）</th><th class=\"num\">预估毛利（美元）</th></tr></thead>";
  const body = document.createElement("tbody");
  rows.forEach((row) => {
    const stamp = activityStamp(row.created_at);
    const tr = document.createElement("tr");
    const time = textCell(stamp.text);
    time.title = stamp.title;
    tr.appendChild(time);
    tr.appendChild(textCell(row.user_email_or_account || "-"));
    tr.appendChild(textCell(row.feature || "-"));
    tr.appendChild(textCell(row.model || "-"));
    tr.appendChild(nodeCell(ledgerStatusBadge(row.status)));
    const credit = document.createElement("td");
    credit.className = "num";
    credit.appendChild(ledgerCreditNode(row));
    tr.appendChild(credit);
    const cost = textCell(formatLedgerCostUsd(row.rh_cost_usd));
    cost.classList.add("num");
    if (row.rh_cost_usd != null && row.rh_cost_usd !== "") cost.title = `${row.rh_cost_usd} USD（可能为估算）`;
    tr.appendChild(cost);
    const estimate = estimatedLedgerMargin(row);
    tr.appendChild(estimatedUsdCell(estimate?.income));
    tr.appendChild(estimatedUsdCell(estimate?.margin));
    body.appendChild(tr);
  });
  table.appendChild(body);
  container.appendChild(table);
}

function renderDashboardRhCard(view) {
  const card = $("dashboardRhCard");
  const value = $("dashboardRhDomesticBalance");
  const meta = $("dashboardRhDomesticMeta");
  const notice = $("dashboardRhNotice");
  const refresh = $("dashboardRhRefresh");
  if (!card || !value || !meta) return;
  card.classList.remove("rh-warning", "rh-danger", "rh-error", "rh-stale");
  meta.removeAttribute("title");
  if (refresh) refresh.disabled = view?.state === "loading" || Date.now() < rhRefreshLockedUntil;
  if (view?.state === "loading") {
    value.replaceChildren(Object.assign(document.createElement("span"), { className: "skeletonLine" }));
    value.removeAttribute("title");
    meta.textContent = "读取国内站余额…";
    if (notice) notice.hidden = true;
    return;
  }
  if (view?.state === "error") {
    card.classList.add("rh-error");
    value.textContent = "—";
    value.title = "";
    meta.textContent = String(view.message || "余额读取失败");
    meta.title = meta.textContent;
    if (notice) notice.hidden = true;
    return;
  }
  const balance = view?.domesticBalance || {};
  const low = view?.lowBalance || {};
  const currency = String(balance.currency || "").toUpperCase();
  const usd = currency === "" || currency === "USD" ? formatUsdAmount(balance.remainMoney) : null;
  if (!usd) {
    card.classList.add("rh-error");
    value.textContent = "—";
    meta.textContent = balance.remainMoney == null ? "尚未检测" : "余额读取失败";
    if (notice) notice.hidden = true;
    return;
  }
  const money = Number(balance.remainMoney);
  const tone = low.stale ? "stale" : money < 2 ? "danger" : money < 5 ? "warning" : "ok";
  if (tone === "danger") card.classList.add("rh-danger");
  if (tone === "warning") card.classList.add("rh-warning");
  if (tone === "stale") card.classList.add("rh-stale");
  value.replaceChildren(document.createTextNode(usd), Object.assign(document.createElement("span"), { className: "unit", textContent: "USD" }));
  value.title = usd + " USD";
  const checked = balance.checkedAt ? `更新于 ${formatDateTime(balance.checkedAt)}` : "尚未检测";
  const bits = ["国内站", checked];
  if (tone === "danger") bits.push("低于阈值");
  if (tone === "warning") bits.push("接近阈值");
  if (tone === "stale") bits.push("缓存已过期");
  meta.textContent = bits.join(" · ");
  if (!notice) return;
  notice.classList.remove("danger", "warning");
  if (tone === "danger") {
    notice.hidden = false;
    notice.classList.add("danger");
    notice.replaceChildren(
      Object.assign(document.createElement("div"), { className: "tipTitle", textContent: "国内站余额低于阈值" }),
      Object.assign(document.createElement("div"), { textContent: `当前 ${usd} USD，低于 2 USD。新的云任务会拒绝，不扣积分，本地任务不受影响。` })
    );
  } else if (tone === "warning") {
    notice.hidden = false;
    notice.classList.add("warning");
    notice.replaceChildren(
      Object.assign(document.createElement("div"), { className: "tipTitle", textContent: "国内站余额接近阈值" }),
      Object.assign(document.createElement("div"), { textContent: `当前 ${usd} USD，低于 5 USD 警告线，暂不阻断新的云任务。` })
    );
  } else if (tone === "stale" && low.blocked) {
    notice.hidden = false;
    notice.classList.add("warning");
    notice.replaceChildren(
      Object.assign(document.createElement("div"), { className: "tipTitle", textContent: "国内站余额缓存已过期" }),
      Object.assign(document.createElement("div"), { textContent: "缓存已过期，已阻断新云任务。不扣积分，本地任务不受影响。" })
    );
  } else if (tone === "stale") {
    notice.hidden = false;
    notice.classList.add("warning");
    notice.replaceChildren(
      Object.assign(document.createElement("div"), { className: "tipTitle", textContent: "国内站余额缓存已过期" }),
      Object.assign(document.createElement("div"), { textContent: "缓存已过期。当前策略是放行并告警，不阻断新的云任务。" })
    );
  } else {
    notice.hidden = true;
    notice.replaceChildren();
  }
}

function renderDashboard(data) {
  dashboardSnapshot = data;
  const results = [data.users, data.credits, data.providers, data.settings].filter(Boolean);
  const users = data.users?.records || [];
  const credits = data.credits?.records || [];
  const totalCredits = credits.reduce((sum, item) => sum + (Number(item.balance || 0) || 0), 0);
  const usersUnconfigured = isUnconfiguredResult(data.users);
  const creditsUnconfigured = isUnconfiguredResult(data.credits);
  const usersEl = $("dashboardUsersCount");
  if (usersEl) usersEl.textContent = usersUnconfigured ? "—" : formatNumber(users.length);
  const creditEl = $("dashboardCreditCost");
  if (creditEl) creditEl.textContent = creditsUnconfigured ? "—" : formatCreditAmount(totalCredits);
  setDataBadge("dashboardDataBadge", hasErrorResult(results) ? { status: "error" } : hasSupabaseResult(results) ? { source: "supabase" } : { source: "mock" });
  const workers = data.workers?.records || [];
  const workersUnavailable = isUnconfiguredResult(data.workers) || isErrorResult(data.workers);
  setText("dashboardWorkersCount", workersUnavailable ? "—" : formatNumber(workers.length));
  renderDashboardRecentActivity();
  const activeUsers = users.filter((user) => normalizeUserStatusValue(user.status) === "active").length;
  setText("dashboardUsersMeta", usersUnconfigured || isErrorResult(data.users) ? "启用人数暂不可用" : `启用 ${formatNumber(activeUsers)} / ${formatNumber(users.length)} 人`);
  const pending = workers.filter(workerPendingApproval).length;
  setText("dashboardWorkersMeta", workersUnavailable ? "机器状态暂不可用" : `待审批 ${formatNumber(pending)} 台 · 已分配 ${formatNumber(workers.filter((worker) => Boolean(worker.owner_id)).length)} 台`);
}

let dataDialogTrigger = null;
function openDataDialog(id) {
  dataDialogTrigger = document.activeElement;
  $(id).hidden = false;
  $(id).querySelector('[role="dialog"]').focus();
}

function closeDataDialog(id) {
  $(id).hidden = true;
  if (dataDialogTrigger?.isConnected) dataDialogTrigger.focus();
  else $("userSearchInput").focus();
}

function openUserLedger(user) {
  $("ledgerUser").value = user ? userAccountLabel(user) || user.id || "" : "";
  for (const id of ["ledgerFeature", "ledgerStatus", "ledgerFrom", "ledgerTo"]) $(id).value = "";
  setText("creditLedgerTarget", user ? `用户：${userAccountLabel(user) || userDisplayName(user)}` : "全部用户");
  openDataDialog("creditLedgerDialog");
  void queryLedger(false);
}

function openActivityDestination() {
  if (dashboardActivityTab === "tasks") {
    showModule("compute");
    return;
  }
  openUserLedger();
}

async function refreshDomesticBalance() {
  const now = Date.now();
  if (now < rhRefreshLockedUntil) return;
  rhRefreshLockedUntil = now + 30000;
  const refresh = $("dashboardRhRefresh");
  const other = $("refreshDomesticBalance");
  if (refresh) {
    refresh.disabled = true;
    refresh.textContent = "刷新中";
  }
  if (other) other.disabled = true;
  try {
    const response = await window.adminAPI.checkAdminRunningHubProviderStatus();
    if (!response?.ok) throw new Error(response?.error || "余额读取失败");
    const result = response.result;
    renderRunningHubProviderHealth(result);
    if (!result?.connected || !result.balance?.supported || result.balance.money == null) {
      throw new Error(result?.error || "RunningHub 未返回可用余额，请在 AI 服务中检测账户");
    }
    if (!(await renderFeatureCreditAdmin())) throw new Error("余额读取失败");
    toast(result.balanceCacheSaved === false ? "已读取最新余额，但共享缓存保存失败" : "已更新国内站余额");
  } catch (err) {
    const message = String(err?.message || "余额读取失败");
    renderDashboardRhCard({ state: "error", message });
    setText("featureCreditStatus", message);
    toast(message);
  } finally {
    if (refresh) refresh.textContent = "刷新国内站余额";
    if (other) other.disabled = false;
    const wait = Math.max(0, rhRefreshLockedUntil - Date.now());
    setTimeout(() => {
      if (refresh) refresh.disabled = false;
    }, wait);
  }
}

// ---------------------------------------------------------------------------
// 算力节点
//
// The GPU pool behind NovaFlow Web. A machine joins by installing the Worker
// and pasting a one-time code minted here; nobody edits a table, configures an
// IP or touches source to add one. This page is the whole operator side of
// that - the app itself only shows whether compute is available.

let computeState = { users: [], writable: false };

const COMPUTE_WORKER_STATUS = {
  idle: "空闲",
  busy: "工作中",
  offline: "离线",
  maintenance: "已停用"
};

// Until the Web migration is applied to this Supabase project, every call here
// comes back "Could not find the table". That is true and useless: it reads
// like a bug when it is just a step nobody has done yet. Say the step.
const COMPUTE_MIGRATION_HINT =
  "这个 Supabase 项目还没有算力池的表。先执行 novaflow-web 的迁移" +
  "（20260922010000_novaflow_web_worker_fabric.sql），再回到这一页。";

function computeErrorText(result) {
  const text = resultErrorText(result);
  if (/Could not find the table/i.test(text) &&
      /gpu_workers|worker_models|web_worker_registration_codes|web_ai_tasks/.test(text)) {
    return COMPUTE_MIGRATION_HINT;
  }
  return text;
}

function computeHeartbeatText(value) {
  if (!value) return "从未";
  const ms = Date.now() - Date.parse(value);
  if (!Number.isFinite(ms)) return "-";
  if (ms < 60000) return Math.max(1, Math.round(ms / 1000)) + " 秒前";
  if (ms < 3600000) return Math.round(ms / 60000) + " 分钟前";
  return formatDateTime(value);
}

function workerPolicyAvailable(worker) {
  return ["enabled", "owner_enabled", "sharing_enabled"].every((key) => typeof worker[key] === "boolean")
    && ["pool", "selected"].includes(worker.sharing_scope) && Array.isArray(worker.allowed_user_ids);
}

function workerPendingApproval(worker) {
  return workerPolicyAvailable(worker) && !worker.owner_id && worker.enabled === false && worker.owner_enabled === false && worker.sharing_enabled === false;
}

function openComputeMachineSettings(worker) {
  const trigger = document.activeElement;
  const overlay = document.createElement("div"); overlay.className = "modalOverlay";
  const panel = document.createElement("form"); panel.className = "modalPanel"; panel.id = "computeMachineSettings";
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "computeMachineTitle");
  const header = document.createElement("div"); header.className = "modalHeader";
  const title = document.createElement("div"); title.className = "modalTitle"; title.id = "computeMachineTitle"; title.textContent = "算力机器设置 · " + (worker.worker_name || worker.id);
  const close = document.createElement("button"); close.type = "button"; close.className = "iconButton"; close.textContent = "×"; close.setAttribute("aria-label", "关闭");
  header.append(title, close);
  const body = document.createElement("div"); body.className = "modalBody";
  const hint = document.createElement("p"); hint.className = "hint"; hint.textContent = workerPendingApproval(worker)
    ? "这台新机器尚未开通。请设置名称、选择本人账号，并勾选启用机器及所需使用权限后保存。"
    : "本人使用和对外分享独立控制。停用后不再领取新任务，正在执行的任务继续完成。";
  body.appendChild(hint);
  const checkbox = (id, label, checked) => {
    const field = document.createElement("label"); field.className = "modalField computeMachineToggle";
    const input = document.createElement("input"); input.type = "checkbox"; input.id = id; input.checked = checked; input.style.width = "auto";
    const text = document.createElement("span"); text.textContent = label; field.append(input, text); body.appendChild(field); return input;
  };
  const enabled = checkbox("computeMachineEnabled", "启用这台机器", worker.enabled);
  const field = (label, input) => { const el = document.createElement("label"); el.className = "modalField"; const text = document.createElement("span"); text.textContent = label; el.append(text, input); body.appendChild(el); };
  const workerName = document.createElement("input"); workerName.id = "computeMachineName"; workerName.type = "text"; workerName.maxLength = 80; workerName.value = worker.worker_name || ""; field("机器名称（由后台管理）", workerName);
  const owner = document.createElement("select"); owner.id = "computeMachineOwner";
  const emptyOwner = document.createElement("option"); emptyOwner.value = ""; emptyOwner.textContent = "未指定本人账号"; owner.appendChild(emptyOwner);
  const users = computeState.users || [];
  for (const user of users) { const option = document.createElement("option"); option.value = user.id; option.textContent = userAccountLabel(user) || user.display_name || user.id; owner.appendChild(option); }
  if (worker.owner_id && !users.some((user) => user.id === worker.owner_id)) { const option = document.createElement("option"); option.value = worker.owner_id; option.textContent = "当前归属 · " + worker.owner_id; owner.appendChild(option); }
  owner.value = worker.owner_id || ""; field("本人账号（设备归属）", owner);
  const ownerEnabled = checkbox("computeMachineOwnerEnabled", "允许本人使用", worker.owner_enabled);
  const sharing = checkbox("computeMachineSharing", "允许对外分享", worker.sharing_enabled);
  const scope = document.createElement("select"); scope.id = "computeMachineSharingScope";
  for (const [value, label] of [["pool", "共享算力池（按账号权限分配）"], ["selected", "仅指定账号"]]) { const option = document.createElement("option"); option.value = value; option.textContent = label; scope.appendChild(option); }
  scope.value = worker.sharing_scope; field("分享范围", scope);
  const selected = document.createElement("fieldset"); selected.id = "computeMachineAllowedUsers"; selected.style.cssText = "min-width:0;border:1px solid #ffffff20;padding:10px";
  const legend = document.createElement("legend"); legend.textContent = "可使用此机器的账号"; selected.appendChild(legend);
  const search = document.createElement("input"); search.type = "search"; search.id = "computeMachineUserSearch"; search.placeholder = "搜索用户名"; search.style.cssText = "width:100%;box-sizing:border-box"; search.setAttribute("aria-label", "搜索可使用此机器的用户名"); selected.appendChild(search);
  const selectionBar = document.createElement("div"); selectionBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 5px";
  const selectAllLabel = document.createElement("label"); selectAllLabel.style.cssText = "display:flex;align-items:center;gap:8px";
  const selectAll = document.createElement("input"); selectAll.type = "checkbox"; selectAll.id = "computeMachineUsersSelectAll"; selectAll.style.width = "auto";
  const selectAllText = document.createElement("span"); selectAllLabel.append(selectAll, selectAllText);
  const selectionCount = document.createElement("span"); selectionCount.className = "hint"; selectionCount.id = "computeMachineUsersCount"; selectionCount.setAttribute("role", "status");
  selectionBar.append(selectAllLabel, selectionCount); selected.appendChild(selectionBar);
  const accountList = document.createElement("div"); accountList.style.cssText = "max-height:160px;overflow:auto"; selected.appendChild(accountList);
  const noMatches = document.createElement("p"); noMatches.className = "hint"; noMatches.textContent = "没有匹配的账号"; selected.appendChild(noMatches);
  const selectedIds = new Set(worker.allowed_user_ids || []);
  const accountRows = [...users];
  for (const id of selectedIds) if (!accountRows.some((user) => user.id === id)) accountRows.push({ id, display_name: "现有授权 · " + id });
  const accountInputs = accountRows.map((user) => {
    const label = document.createElement("label"); label.style.cssText = "display:flex;gap:8px;align-items:center;padding:5px";
    const input = document.createElement("input"); input.type = "checkbox"; input.value = user.id; input.checked = selectedIds.has(user.id); input.style.width = "auto";
    const text = document.createElement("span"); text.textContent = userAccountLabel(user) || user.display_name || user.id; label.append(input, text); accountList.appendChild(label);
    const searchText = [text.textContent, user.account, user.username, user.display_name, user.email].filter(Boolean).join(" ").toLocaleLowerCase();
    input.addEventListener("change", () => { if (input.checked) selectedIds.add(user.id); else selectedIds.delete(user.id); refreshAccounts(); });
    return { label, input, searchText };
  });
  const refreshAccounts = () => {
    const query = search.value.trim().toLocaleLowerCase();
    const visible = accountInputs.filter(({ label, searchText }) => { const matches = !query || searchText.includes(query); label.hidden = !matches; label.style.display = matches ? "flex" : "none"; return matches; });
    const checkedCount = visible.filter(({ input }) => input.checked).length;
    selectAllText.textContent = query ? "全选搜索结果" : "全选";
    selectAll.checked = visible.length > 0 && checkedCount === visible.length;
    selectAll.indeterminate = checkedCount > 0 && checkedCount < visible.length;
    selectAll.disabled = visible.length === 0;
    selectionCount.textContent = "已选 " + selectedIds.size + " / " + accountInputs.length + " 人" + (query ? " · 匹配 " + visible.length + " 人" : "");
    noMatches.hidden = visible.length > 0;
  };
  search.addEventListener("input", refreshAccounts);
  selectAll.addEventListener("change", () => {
    for (const { label, input } of accountInputs) if (!label.hidden) { input.checked = selectAll.checked; if (input.checked) selectedIds.add(input.value); else selectedIds.delete(input.value); }
    refreshAccounts();
  });
  refreshAccounts();
  body.appendChild(selected);
  const summary = document.createElement("p"); summary.className = "hint"; summary.id = "computeMachinePolicySummary"; body.appendChild(summary);
  const sync = () => {
    scope.disabled = !sharing.checked; selected.hidden = !sharing.checked || scope.value !== "selected";
    summary.textContent = !enabled.checked ? "当前设置：机器未启用，不会执行任务。" : !ownerEnabled.checked && !sharing.checked ? "当前设置：本人和对外使用均关闭，不会执行任务。" : "当前设置：" + [ownerEnabled.checked ? "允许本人使用" : "本人使用关闭", sharing.checked ? "允许对外分享" : "对外分享关闭"].join("；");
  };
  for (const input of [scope, sharing, enabled, ownerEnabled]) input.addEventListener("change", sync); sync();
  const status = document.createElement("div"); status.className = "modalStatus"; status.id = "computeMachineSaveStatus"; status.setAttribute("role", "status"); body.appendChild(status);
  const actions = document.createElement("div"); actions.className = "modalActions";
  const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn secondary"; cancel.textContent = "取消";
  const save = document.createElement("button"); save.type = "submit"; save.className = "btn primary"; save.textContent = "保存设置"; actions.append(cancel, save);
  let saving = false;
  const finish = () => { if (saving) return; document.removeEventListener("keydown", onKey, true); overlay.remove(); if (trigger?.isConnected) trigger.focus(); };
  const onKey = (event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(); }
    if (event.key === "Tab") { const controls = [...panel.querySelectorAll("button,input,select")].filter((el) => !el.disabled && el.getClientRects().length); const first = controls[0], last = controls.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }
  };
  cancel.addEventListener("click", finish); close.addEventListener("click", finish);
  document.addEventListener("keydown", onKey, true);
  panel.addEventListener("submit", async (event) => {
    event.preventDefault(); if (saving) return;
    const ids = [...selectedIds];
    if (!workerName.value.trim() || workerName.value.trim().length > 80) { status.textContent = "请输入 1–80 个字符的机器名称"; workerName.focus(); return; }
    if (!owner.value) { status.textContent = "请选择设备归属账号"; owner.focus(); return; }
    if (sharing.checked && scope.value === "selected" && !ids.length) { status.textContent = "请至少选择一个可使用算力的账号"; return; }
    saving = true; save.disabled = true; cancel.disabled = true; close.disabled = true; status.textContent = "正在保存…";
    try {
      const response = await window.adminAPI.setAdminGpuWorkerAccessPolicy({ id: worker.id, owner_id: owner.value || null,
        worker_name: workerName.value.trim(),
        enabled: enabled.checked, owner_enabled: ownerEnabled.checked, sharing_enabled: sharing.checked, sharing_scope: scope.value, allowed_user_ids: ids });
      if (!response?.ok || response.result?.ok !== true) throw Error(response?.result?.error || response?.error || "保存失败");
      saving = false; finish(); toast("算力机器设置已保存"); await loadComputeData();
    } catch (error) { status.textContent = String(error?.message || error); }
    finally { saving = false; save.disabled = false; cancel.disabled = false; close.disabled = false; }
  });
  panel.append(header, body, actions); overlay.appendChild(panel); document.body.appendChild(overlay); close.focus();
}

function renderComputeWorkers(workersResult) {
  const status = $("computeWorkerStatus");
  const writable = workersResult.source === "supabase" && workersResult.status !== "error";
  if (status) {
    status.textContent = isErrorResult(workersResult)
      ? computeErrorText(workersResult)
      : (isUnconfiguredResult(workersResult) ? "未配置" : (writable ? (workersResult.records || []).length + " 台" : "Supabase 未配置，不能写入"));
  }

  if (isUnconfiguredResult(workersResult)) {
    ["computeStatTotal", "computeStatIdle", "computeStatBusy", "computeStatOffline", "computeStatCompleted"].forEach((id) => setText(id, "—"));
    replaceRows("computeWorkersTableBody", [], 11, UNCONFIGURED_TEXT);
    return;
  }
  const workers = workersResult.records || [];
  const countByStatus = (value) => workers.filter((item) => item.enabled !== false && String(item.status || "") === value).length;
  const sumOf = (field) => workers.reduce((sum, item) => sum + (Number(item[field] || 0) || 0), 0);
  setText("computeStatTotal", formatNumber(workers.length));
  setText("computeStatIdle", formatNumber(countByStatus("idle")));
  setText("computeStatBusy", formatNumber(countByStatus("busy")));
  setText("computeStatOffline", formatNumber(workers.filter((item) => item.enabled === false || ["offline", "maintenance"].includes(String(item.status || ""))).length));
  setText("computeStatCompleted", `${formatNumber(sumOf("total_completed"))} / ${formatNumber(sumOf("total_failed"))}`);

  const rows = workers.map((item) => {
    const pending = workerPendingApproval(item);
    const tr = document.createElement("tr");
    tr.appendChild(textCell(item.worker_name || item.id));
    const owner = computeState.users?.find((user) => user.id === item.owner_id);
    tr.appendChild(textCell(owner ? userAccountLabel(owner) || owner.display_name || owner.id : item.owner_id || "待分配账号"));
    tr.appendChild(textCell(
      (item.gpu_name || "GPU 未知") + (item.vram_mb ? " · " + Math.round(Number(item.vram_mb) / 1024) + "GB" : "")
    ));
    tr.appendChild(textCell(item.comfy_version || "-"));
    tr.appendChild(textCell(Number(item.total_completed || 0) + " / " + Number(item.total_failed || 0)));
    tr.appendChild(textCell(computeHeartbeatText(item.last_heartbeat)));

    // Whether anyone but the owner can fetch results from this node.
    //
    // A node behind a home router has no address to publish, so it registers
    // 127.0.0.1 - which resolves to the VIEWER's own machine for everybody
    // else. The Worker opens a Cloudflare tunnel to solve that; when it has
    // not, results only reach a browser running on the node itself. That is
    // invisible from every other column here, and it is the first thing to
    // look at when somebody says they cannot download.
    const reachable = String(item.transport || "") === "tunnel";
    // statusBadge picks its colour from the English status words, so a Chinese
    // label would come out unstyled. Build the badge directly.
    const badge = document.createElement("span");
    badge.className = "badge " + (reachable ? "active" : "expired");
    badge.textContent = reachable ? "对外可达" : "仅本机";
    const address = nodeCell(badge);
    address.title = reachable
      ? "已开隧道：获授权的任务可从这台机器取回结果" + (item.endpoint_url ? "\n" + item.endpoint_url : "")
      : "没有对外地址：只有这台机器上的浏览器能取回结果。请确认 Worker 是 0.4.0 或更新，并且能连外网。";
    tr.appendChild(address);

    // 普通 / 高级节点. Changing it takes effect at once: the scheduler reads
    // the tier off the row for every claim.
    const tierSelect = createTableSelect(GPU_WORKER_TIER_OPTIONS, normalizeGpuWorkerTier(item.tier), !writable, "tier");
    tierSelect.addEventListener("change", async () => {
      tierSelect.disabled = true;
      try {
        const res = await window.adminAPI.setAdminGpuWorkerTier({ id: item.id, tier: tierSelect.value });
        if (!res?.ok || res.result?.ok === false) {
          throw new Error(String(res?.error || res?.result?.error || "修改等级失败"));
        }
        toast(`${item.worker_name || "节点"} 已设为${GPU_WORKER_TIER_TEXT[normalizeGpuWorkerTier(tierSelect.value)]}`);
        await loadComputeData();
      } catch (err) {
        if (status) status.textContent = String(err?.message || err);
        tierSelect.value = normalizeGpuWorkerTier(item.tier);
        tierSelect.disabled = false;
      }
    });
    tr.appendChild(nodeCell(tierSelect));

    tr.appendChild(nodeCell(statusBadge(COMPUTE_WORKER_STATUS[item.status] || item.status)));
    const policyReady = workerPolicyAvailable(item);
    const access = !policyReady ? "权限设置需升级" : pending ? "待审批" : !item.enabled ? "已停用" : [item.owner_enabled ? "本人可用" : "本人禁用", item.sharing_enabled ? (item.sharing_scope === "selected" ? "指定用户 " + item.allowed_user_ids.length + " 人" : "共享池") : "未分享"].join(" · ");
    tr.appendChild(textCell(access));

    const action = document.createElement("td");
    if (writable) {
      const actions = document.createElement("div");
      actions.className = "tableActions";
      const settings = document.createElement("button"); settings.type = "button"; settings.className = "btn secondary"; settings.textContent = pending ? "分配并审批" : "机器设置";
      settings.disabled = !policyReady || !computeState.writable;
      settings.title = policyReady ? "配置本人账号、本人使用与对外分享" : "请先应用算力访问策略数据库迁移";
      settings.addEventListener("click", () => openComputeMachineSettings(item)); actions.appendChild(settings);
      const stopped = item.enabled === false;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn secondary";
      button.textContent = stopped ? "恢复" : "停用";
      button.disabled = !policyReady || pending;
      button.title = pending ? "请先分配本人账号，并在机器设置中开通所需权限" : policyReady ? "控制接收新任务，不改变节点心跳" : "请先应用算力访问策略数据库迁移";
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const res = await window.adminAPI.setAdminGpuWorkerStatus({
            id: item.id,
            status: stopped ? "idle" : "maintenance"
          });
          if (!res?.ok || res.result?.ok === false) {
            throw new Error(String(res?.error || res?.result?.error || "操作失败"));
          }
          await loadComputeData();
        } catch (err) {
          if (status) status.textContent = String(err?.message || err);
          button.disabled = false;
        }
      });
      actions.appendChild(button);

      // A node that is gone for good. Only once it stopped heartbeating (or
      // was taken out of service), so a running Worker never loses its row.
      const beat = Date.parse(item.last_heartbeat || "") || 0;
      const live = ["idle", "busy"].includes(String(item.status || "")) && Date.now() - beat < 2 * 60 * 1000;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn danger";
      remove.textContent = "删除";
      remove.disabled = live && !pending;
      remove.title = pending ? "删除未分配账号、未开通任何权限的待审批机器" : live ? "节点在线时不能删除：请先在助手停止节点，等它离线" : "删除这台节点的记录";
      remove.addEventListener("click", async () => {
        const name = String(item.worker_name || item.id || "");
        const confirmed = await confirmByTyping({
          title: "删除算力节点",
          hint: name,
          warning: "会删除这台节点和它上报的模型清单；使用历史及节点名称独立保留。再次接入需要重新登记并由后台审批。",
          label: "输入节点名称确认",
          expected: name,
          confirmText: "确认删除"
        });
        if (!confirmed) return;
        remove.disabled = true;
        try {
          const res = await window.adminAPI.deleteAdminGpuWorker({ id: item.id });
          if (!res?.ok || res.result?.ok === false) {
            throw new Error(String(res?.error || res?.result?.error || "删除失败"));
          }
          toast("算力节点已删除");
          await loadComputeData();
        } catch (err) {
          if (status) status.textContent = String(err?.message || err);
          remove.disabled = false;
        }
      });
      actions.appendChild(remove);
      action.appendChild(actions);
    } else {
      action.textContent = "-";
    }
    tr.appendChild(action);
    return tr;
  });

  replaceRows(
    "computeWorkersTableBody",
    rows,
    11,
    isErrorResult(workersResult) ? computeErrorText(workersResult) : "还没有算力机器；对方启动助手后会自动登记，等待后台审批"
  );
}

// Who generated, how much, and on whose machine.
//
// Deliberately no prompt, no parameters, no output: the columns that hold
// them are not even selected. Seeing that a user ran 40 generations on a
// given node is an operations question; reading what they made is not, and
// an admin screen is the wrong place to answer it by accident.
let computeUsageSnapshot = { records: [] }, computeUsageUsers = new Map();
let computeUsageDetail = { userId:'', name:'', offset:0, total:0, loading:false, sequence:0 };
const COMPUTE_USAGE_PAGE_SIZE = 50;
let computeUsageDeleting=false;
const computeUsageFinished=task=>['completed','failed','cancelled','expired'].includes(task.status);
async function deleteComputeUsageRecords(userId,name,taskId=null) {
  if(computeUsageDeleting)return;
  computeUsageDeleting=true;
  const before=new Date().toISOString();
  try {
    const confirmed=await confirmByTyping({title:taskId?'删除这条使用记录':'删除此用户的已结束记录',hint:name,
      warning:taskId?'只删除这条使用记录，不修改积分流水、余额或生成文件。删除后不可恢复。':'删除本次确认之前提交的已结束记录；排队和执行中的任务保留。不修改积分流水、余额或生成文件。删除后不可恢复。',
      label:'输入用户名确认',expected:name,confirmText:'确认删除'});
    if(!confirmed)return;
    const response=await window.adminAPI.deleteAdminComputeUsage({userId,taskId,before,confirmed:true});
    if(!response?.ok||response.result?.ok!==true)throw Error(response?.error||response?.result?.error||'删除失败');
    toast('已删除 '+response.result.deleted+' 条使用记录');
    await Promise.all([loadComputeData(),loadAdminData()]);
    if(!$('computeUsageDialog').hidden){computeUsageDetail.offset=0;await loadComputeUsageDetail();}
  } catch(error){toast(String(error?.message||error));setText('computeUsageStatus','删除失败：'+String(error?.message||error));}
  finally {computeUsageDeleting=false;}
}
function computeHistoryNode(task) {
  return task.worker_name || (task.assigned_worker_id ? '历史节点 · ' + task.assigned_worker_id.slice(0,8) : '未分配节点');
}
function renderComputeUsage(usageResult, usersResult) {
  if (usageResult) computeUsageSnapshot = usageResult;
  if (usersResult) computeUsageUsers = new Map((usersResult.records || []).map(user=>[user.id,user]));
  const result = computeUsageSnapshot, records = result.records || [];
  const total = records.reduce((sum,row)=>sum+Number(row.total_tasks || 0),0);
  setText('computeUsageStatus',isErrorResult(result) ? computeErrorText(result) : total+' 条任务');
  const query = ($('computeUsageSearch')?.value || '').trim().toLocaleLowerCase();
  const rows = records.filter(row=>{
    const user=computeUsageUsers.get(row.user_id);
    return !query || [userAccountLabel(user),user?.display_name,row.user_account,row.user_id].filter(Boolean).join(' ').toLocaleLowerCase().includes(query);
  }).map(row=>{
    const user=computeUsageUsers.get(row.user_id), name=userAccountLabel(user)||user?.display_name||row.user_account||row.user_id.slice(0,8);
    const tr=document.createElement('tr');tr.appendChild(textCell(name));
    tr.appendChild(textCell(String(row.total_tasks)+(Number(row.failed_tasks)>0?'（失败 '+row.failed_tasks+'）':'')));
    tr.appendChild(textCell((row.workers || []).map(node=>(node.name || '历史节点 · '+node.id.slice(0,8))+' ×'+node.tasks).join('、') || '未分配节点'));
    tr.appendChild(textCell(row.latest_at?formatDateTime(row.latest_at):'—'));
    const detail=document.createElement('button');detail.type='button';detail.className='btn secondary small';detail.textContent='查看明细';
    detail.addEventListener('click',()=>openComputeUsageDetail(row.user_id,name));
    const actions=document.createElement('div');actions.className='tableActions';actions.appendChild(detail);
    const remove=document.createElement('button');remove.type='button';remove.className='btn danger small';remove.textContent='删除已结束记录';
    remove.addEventListener('click',()=>deleteComputeUsageRecords(row.user_id,name));actions.appendChild(remove);
    tr.appendChild(nodeCell(actions));return tr;
  });
  replaceRows('computeUsageTableBody',rows,5,isErrorResult(result)?computeErrorText(result):query?'没有匹配的用户记录':'暂无使用记录');
}
function openComputeUsageDetail(userId,name) {
  computeUsageDetail = {userId,name,offset:0,total:0,loading:false,sequence:computeUsageDetail.sequence+1};
  $('computeUsageDetailStatus').value='';setText('computeUsageTitle',name+' · 算力使用明细');
  openDataDialog('computeUsageDialog');void loadComputeUsageDetail();
}
async function loadComputeUsageDetail() {
  const sequence=++computeUsageDetail.sequence;
  const userId=computeUsageDetail.userId, offset=computeUsageDetail.offset;
  computeUsageDetail.loading=true;
  $('computeUsageDetailPrevious').disabled=true;$('computeUsageDetailNext').disabled=true;$('computeUsageDetailRefresh').disabled=true;
  setText('computeUsageDetailCount','正在读取…');replaceRows('computeUsageDetailBody',[],7,'正在读取任务明细…');
  try {
    const response=await window.adminAPI.getAdminWebTaskUsage({userId,offset,limit:COMPUTE_USAGE_PAGE_SIZE,status:$('computeUsageDetailStatus').value});
    if(sequence!==computeUsageDetail.sequence)return;
    if(!response?.ok || isErrorResult(response.result))throw Error(response?.error || computeErrorText(response.result) || '读取失败');
    const result=response.result || {}, tasks=result.records || [];
    computeUsageDetail.total=Number(result.total || 0);
    const rows=tasks.map(task=>{
      const tr=document.createElement('tr');
      const cell=(primary,secondary)=>{const td=document.createElement('td');td.appendChild(Object.assign(document.createElement('div'),{textContent:primary}));if(secondary)td.appendChild(Object.assign(document.createElement('div'),{className:'hint',textContent:secondary}));return td;};
      tr.appendChild(cell(formatDateTime(task.created_at),task.id));
      tr.appendChild(cell(({image:'图像生成',video:'视频生成',renderer_workflow:'工作流计算',matting:'抠图',prompt_assistant:'提示词助手'})[task.task_type]||task.task_type||'—',task.model_id||''));
      tr.appendChild(textCell(computeHistoryNode(task)));
      tr.appendChild(cell(WEB_TASK_STATUS_TEXT[task.status]||task.status,[task.error_code,task.error_message].filter(Boolean).join(' · ')));
      const ended=task.completed_at||task.failed_at||task.cancelled_at;
      const elapsed=ended&&task.started_at?Date.parse(ended)-Date.parse(task.started_at):NaN;
      tr.appendChild(cell(Number.isFinite(elapsed)&&elapsed>=0?durationText(elapsed):'—',Number(task.attempt_count)>1?'尝试 '+task.attempt_count+' 次':''));
      tr.appendChild(textCell(formatCreditAmount(task.charged_credit_cost),'num'));
      const remove=document.createElement('button');remove.type='button';remove.className='btn danger small';remove.textContent='删除';remove.disabled=!computeUsageFinished(task);remove.title=remove.disabled?'排队或执行中的记录不能删除':'仅删除这条使用记录';
      remove.addEventListener('click',()=>deleteComputeUsageRecords(userId,computeUsageDetail.name,task.id));tr.appendChild(nodeCell(remove));return tr;
    });
    replaceRows('computeUsageDetailBody',rows,7,'该用户在此状态下暂无任务记录');
    setText('computeUsageDetailCount','共 '+formatNumber(computeUsageDetail.total)+' 条 · 第 '+(Math.floor(offset/COMPUTE_USAGE_PAGE_SIZE)+1)+' 页');
    $('computeUsageDetailPrevious').disabled=offset===0;
    $('computeUsageDetailNext').disabled=!result.hasMore;
  } catch(error) {
    if(sequence!==computeUsageDetail.sequence)return;
    replaceRows('computeUsageDetailBody',[],7,'读取失败：'+String(error?.message||error));setText('computeUsageDetailCount','读取失败，请重试');
  } finally {
    if(sequence===computeUsageDetail.sequence){computeUsageDetail.loading=false;$('computeUsageDetailRefresh').disabled=false;}
  }
}

async function loadComputeData() {
  try {
    const workers = await loadAdminDataset("getAdminGpuWorkers", "computeDataBadge");
    const users = await loadAdminDataset("getAdminUsers");
    const usage = await loadAdminDataset("getAdminComputeUsageSummary");
    computeState = { users: users.records || [], writable: users.source === "supabase" && users.status !== "error" };
    renderComputeWorkers(workers);
    renderComputeUsage(usage, users, workers);
  } catch (err) {
    const status = $("computeWorkerStatus");
    if (status) status.textContent = String(err?.message || err);
  }
}

async function loadDashboardLedger() {
  if (typeof window.adminAPI?.queryCreditLedger !== "function") return { records: [], error: "余额读取失败" };
  const response = await window.adminAPI.queryCreditLedger({
    status: "settled",
    limit: 20
  });
  if (!response?.ok) return { records: [], error: "积分流水读取失败" };
  return response.result || { records: [] };
}

async function loadAdminData() {
  try {
    renderDashboardRhCard({ state: "loading" });
    const [users, credits, providers, settings, runninghubStatus, usage, workers, ledger] = await Promise.all([
      loadAdminDataset("getAdminUsers", "usersDataBadge"),
      loadAdminDataset("getAdminCredits"),
      loadAdminDataset("getAdminAiProviders", "aiServicesDataBadge"),
      loadAdminDataset("getAdminSystemSettings", "settingsDataBadge"),
      loadAdminProviderStatus("getAdminRunningHubProviderStatus"),
      typeof window.adminAPI?.getAdminWebTaskUsage === "function"
        ? window.adminAPI.getAdminWebTaskUsage({ limit: 100 }).then((response) => response?.result || { records: [] })
        : { records: [] },
      loadAdminDataset("getAdminGpuWorkers"),
      loadDashboardLedger()
    ]);
    const results = [users, credits, providers, settings];

    setAdminDataSourceStatus(results);
    setDataBadge("aiServicesDataBadge", hasErrorResult([providers, settings]) ? { status: "error" } : hasSupabaseResult([providers, settings]) ? { source: "supabase" } : { source: "mock" });

    renderUsers(users, credits);
    renderAiServices(providers, settings, null, null, runninghubStatus);
    renderProviderRuntimeConfigControls(null, null, runninghubStatus);
    syncCreditAdjustment(users, credits);
    renderDashboard({ users, credits, providers, settings, runninghubStatus, usage, workers, ledger });
    await Promise.all([renderFeatureCreditAdmin(), loadProfitEstimateSettings(), loadProfitSummary()]);
  } catch (err) {
    const message = `Supabase Error: ${String(err?.message || err)}`;
    setAdminDataSourceStatus([{ status: "error" }]);
    ["dashboardDataBadge", "usersDataBadge", "aiServicesDataBadge"].forEach((id) => setDataBadge(id, "Supabase Error"));
    replaceRows("usersTableBody", [], 8, message);
    replaceRows("aiProvidersTableBody", [], 5, message);
    dashboardSnapshot = { usage: { source: "supabase", status: "error", records: [], error: message }, ledger: { records: [], error: message } };
    renderDashboardRecentActivity();
    renderDashboardRhCard({ state: "error", message: "余额读取失败" });
  }
}

function createAdminUserPayload() {
  return {
    accountName: $("newUserAccount")?.value.trim() || "",
    password: $("newUserPassword")?.value || "",
    displayName: $("newUserDisplayName")?.value.trim() || "",
    plan: normalizeUserPlanValue($("newUserPlan")?.value),
    status: $("newUserStatus")?.value || "active",
    initialCredits: Number($("newUserInitialCredits")?.value || 0),
    maxSessions: Number($("newUserMaxSessions")?.value || 1),
    expiresAt: $("newUserExpiresAt")?.value || "",
    note: $("newUserNote")?.value.trim() || ""
  };
}

function clearCreateAdminUserForm() {
  if ($("newUserAccount")) $("newUserAccount").value = "";
  if ($("newUserPassword")) $("newUserPassword").value = "";
  if ($("newUserDisplayName")) $("newUserDisplayName").value = "";
  if ($("newUserPlan")) $("newUserPlan").value = "trial";
  if ($("newUserStatus")) $("newUserStatus").value = "active";
  if ($("newUserInitialCredits")) $("newUserInitialCredits").value = "0";
  if ($("newUserMaxSessions")) $("newUserMaxSessions").value = "1";
  if ($("newUserExpiresAt")) $("newUserExpiresAt").value = "";
  if ($("newUserNote")) $("newUserNote").value = "";
}

async function createAdminUser() {
  const status = $("createUserStatus");
  const payload = createAdminUserPayload();
  if (!userManagementState.createWritable) {
    alert("当前不是完整 Supabase 可写数据，不能创建后台用户。请确认 users 和 credits 能正常读取。");
    return;
  }
  const accountName = normalizeAccountInput(payload.accountName);
  if (!accountName) {
    alert("请填写账号");
    return;
  }
  if (accountName.length < 2 || accountName.length > 64 || !/^[a-z0-9._-]+$/.test(accountName)) {
    alert("账号需要 2-64 个字符，只能包含小写字母、数字、点、下划线或短横线");
    return;
  }
  if (!payload.password || payload.password.length < 6) {
    alert("初始密码至少需要 6 位");
    return;
  }
  if (!Number.isInteger(payload.initialCredits) || payload.initialCredits < 0) {
    alert("初始积分必须是大于等于 0 的整数");
    return;
  }
  if (!Number.isInteger(payload.maxSessions) || payload.maxSessions < 1 || payload.maxSessions > 99) {
    alert("同时在线数必须是 1-99 的整数");
    return;
  }

  const confirmed = confirm(`确定创建登录账号 ${accountName}？\n初始积分：${formatNumber(payload.initialCredits)}\n同时在线：${payload.maxSessions} 处\n有效期：${payload.expiresAt ? `至 ${payload.expiresAt}` : "永久"}\n用户将使用此账号和初始密码登录 NovaFlow。`);
  if (!confirmed) return;

  try {
    if (status) status.textContent = "创建中...";
    const res = await window.adminAPI.createAdminUser(payload);
    const result = res?.result || {};
    if (!res?.ok || result.status === "error" || result.ok === false) {
      if (status) status.textContent = "创建失败";
      alert(result.error || res?.error || "创建用户失败");
      return;
    }
    if (status) status.textContent = "已创建";
    clearCreateAdminUserForm();
    closeDrawer($("userCreateDrawer"));
    toast("后台用户已创建");
    await loadAdminData();
  } catch (err) {
    if (status) status.textContent = "创建失败";
    alert(`创建用户失败：${String(err?.message || err)}`);
  }
}

async function saveUserRow(button) {
  const row = button?.closest("tr");
  const userId = button?.dataset?.userId || "";
  if (!userManagementState.writable) {
    alert("当前不是 Supabase 可写数据，不能更新用户。");
    return;
  }
  if (!row || !userId) {
    alert("无法识别要更新的用户");
    return;
  }
  const status = row.querySelector('select[data-field="status"]')?.value || "active";
  const plan = normalizeUserPlanValue(row.querySelector('select[data-field="plan"]')?.value);
  const maxSessions = Number(row.querySelector('input[data-field="maxSessions"]')?.value || 0);
  const expiresAt = row.querySelector('input[data-field="expiresAt"]')?.value || "";
  const user = userManagementState.users.find((item) => String(item.id || "") === String(userId));
  const oldStatus = normalizeUserStatusValue(user?.status);
  const oldPlan = normalizeUserPlanValue(user?.plan);
  const oldMaxSessions = userMaxSessions(user);
  const oldExpiresAt = localDateInputValue(user?.expires_at);
  if (!Number.isInteger(maxSessions) || maxSessions < 1 || maxSessions > 99) {
    alert("同时在线数必须是 1-99 的整数");
    return;
  }
  if (status === oldStatus && plan === oldPlan && maxSessions === oldMaxSessions && expiresAt === oldExpiresAt) {
    toast("用户信息没有变化");
    return;
  }
  const planLabel = (value) => (USER_PLAN_OPTIONS.find(([key]) => key === value) || [value, value])[1];
  const expiryLabel = (value) => value ? `至 ${value}` : "永久";
  const changes = [];
  const patch = { userId };
  if (plan !== oldPlan) {
    changes.push(`账户类型：${planLabel(oldPlan)} -> ${planLabel(plan)}`);
    patch.plan = plan;
  }
  if (status !== oldStatus) {
    changes.push(`状态：${oldStatus} -> ${status}`);
    patch.status = status;
  }
  if (maxSessions !== oldMaxSessions) {
    changes.push(`同时在线：${oldMaxSessions} -> ${maxSessions}${maxSessions < oldMaxSessions ? "（多出的登录会被挤下线）" : ""}`);
    patch.maxSessions = maxSessions;
  }
  if (expiresAt !== oldExpiresAt) {
    changes.push(`有效期：${expiryLabel(oldExpiresAt)} -> ${expiryLabel(expiresAt)}`);
    patch.expiresAt = expiresAt;
  }
  const confirmed = confirm(`确定更新 ${userAccountLabel(user) || userId}？\n${changes.join("\n")}`);
  if (!confirmed) return;

  try {
    button.disabled = true;
    button.textContent = "保存中...";
    const res = await window.adminAPI.updateAdminUser(patch);
    const result = res?.result || {};
    if (!res?.ok || result.status === "error" || result.ok === false) {
      alert(result.error || res?.error || "更新用户失败");
      return;
    }
    toast("用户已更新");
    await loadAdminData();
  } catch (err) {
    alert(`更新用户失败：${String(err?.message || err)}`);
  } finally {
    button.disabled = false;
    button.textContent = "保存";
  }
}

// Type-to-confirm, because window.prompt does not exist here.
//
// Electron's renderer THROWS "prompt() is not supported." rather than
// returning null, so `const typed = prompt(...)` took the whole handler down
// with it. Both delete buttons went through one, inside an async click
// handler with no catch, so the exception became an unhandled rejection and
// the button did nothing at all - every time, with nothing on screen to say
// why.
//
// One dialog now states the consequence and keeps its button disabled until
// the name is typed exactly, which is what the confirm()+prompt() pair was
// reaching for.
function confirmByTyping({ title, hint, warning, label, expected, confirmText }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "modalOverlay";

    const panel = document.createElement("div");
    panel.className = "modalPanel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");

    const header = document.createElement("div");
    header.className = "modalHeader";
    const headings = document.createElement("div");
    const titleEl = document.createElement("div");
    titleEl.className = "modalTitle";
    titleEl.textContent = title;
    headings.appendChild(titleEl);
    if (hint) {
      const hintEl = document.createElement("div");
      hintEl.className = "modalHint";
      hintEl.textContent = hint;
      headings.appendChild(hintEl);
    }
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "iconButton";
    closeButton.setAttribute("aria-label", "关闭");
    closeButton.textContent = "×";
    header.appendChild(headings);
    header.appendChild(closeButton);

    const body = document.createElement("div");
    body.className = "modalBody";
    if (warning) {
      const warn = document.createElement("div");
      warn.className = "modalStatus";
      warn.textContent = warning;
      body.appendChild(warn);
    }
    const field = document.createElement("label");
    field.className = "modalField";
    const fieldLabel = document.createElement("span");
    fieldLabel.textContent = label;
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.placeholder = expected;
    field.appendChild(fieldLabel);
    field.appendChild(input);
    body.appendChild(field);

    const actions = document.createElement("div");
    actions.className = "modalActions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn secondary";
    cancel.textContent = "取消";
    const submit = document.createElement("button");
    submit.type = "button";
    submit.className = "btn danger";
    submit.textContent = confirmText || "确认删除";
    submit.disabled = true;
    actions.appendChild(cancel);
    actions.appendChild(submit);

    panel.appendChild(header);
    panel.appendChild(body);
    panel.appendChild(actions);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    const matches = () =>
      String(input.value).trim().toLowerCase() === String(expected).trim().toLowerCase();

    function finish(result) {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(result);
    }
    function onKey(event) {
      if (event.key === "Escape") { event.preventDefault(); finish(false); }
      else if (event.key === "Enter" && matches()) { event.preventDefault(); finish(true); }
    }

    input.addEventListener("input", () => { submit.disabled = !matches(); });
    submit.addEventListener("click", () => { if (matches()) finish(true); });
    cancel.addEventListener("click", () => finish(false));
    closeButton.addEventListener("click", () => finish(false));
    overlay.addEventListener("mousedown", (event) => { if (event.target === overlay) finish(false); });
    document.addEventListener("keydown", onKey, true);
    setTimeout(() => { try { input.focus(); } catch (_) {} }, 30);
  });
}

async function deleteUserRow(button) {
  const userId = button?.dataset?.userId || "";
  if (!userManagementState.deleteWritable) {
    alert("当前不是 Supabase 可写数据，不能删除用户。");
    return;
  }
  if (!userId) {
    alert("无法识别要删除的用户");
    return;
  }
  const user = userManagementState.users.find((item) => String(item.id || "") === String(userId));
  const accountLabel = userAccountLabel(user);
  if (!accountLabel) {
    alert("无法识别要删除用户的账号");
    return;
  }
  const confirmed = await confirmByTyping({
    title: "删除用户",
    hint: accountLabel,
    warning: "会删除后台用户资料、积分余额和可匹配的 Auth 登录身份。不可恢复。",
    label: "输入账号确认",
    expected: accountLabel
  });
  if (!confirmed) return;

  try {
    button.disabled = true;
    button.textContent = "删除中...";
    const res = await window.adminAPI.deleteAdminUser({
      userId,
      confirmAccount: accountLabel
    });
    const result = res?.result || {};
    if (!res?.ok || result.status === "error" || result.ok === false) {
      alert(result.error || res?.error || "删除用户失败");
      return;
    }
    await verifyDeletedUserGone(userId);
    toast("用户已删除");
    await loadAdminData();
  } catch (err) {
    alert(`删除用户失败：${String(err?.message || err)}`);
  } finally {
    button.disabled = false;
    button.textContent = "删除";
  }
}

async function resetUserPassword(button) {
  const userId = button?.dataset?.userId || "";
  if (!userManagementState.writable) {
    alert("当前不是 Supabase 可写数据，不能修改密码。");
    return;
  }
  const user = userManagementState.users.find((item) => String(item.id || "") === String(userId));
  const accountLabel = userAccountLabel(user);
  if (!userId || !accountLabel) {
    alert("无法识别要修改密码的用户");
    return;
  }
  openPasswordEditDialog({ userId, accountLabel });
}

function setPasswordEditStatus(message, tone) {
  const el = $("passwordEditStatus");
  if (!el) return;
  el.textContent = String(message || "");
  el.classList.remove("error", "success");
  if (tone) el.classList.add(tone);
}

function openPasswordEditDialog(payload) {
  passwordEditState = {
    userId: String(payload?.userId || ""),
    accountLabel: String(payload?.accountLabel || "")
  };
  $("passwordEditAccount").textContent = passwordEditState.accountLabel
    ? `账号：${passwordEditState.accountLabel}`
    : "-";
  $("passwordEditValue").value = "";
  $("passwordEditConfirmValue").value = "";
  setPasswordEditStatus("密码只写入 Supabase Auth，不会显示给用户。");
  $("passwordEditDialog").hidden = false;
  setTimeout(() => $("passwordEditValue")?.focus(), 0);
}

function closePasswordEditDialog() {
  $("passwordEditDialog").hidden = true;
  $("passwordEditValue").value = "";
  $("passwordEditConfirmValue").value = "";
  passwordEditState = { userId: "", accountLabel: "" };
  setPasswordEditStatus("");
}

async function submitPasswordEditDialog() {
  const userId = passwordEditState.userId;
  const accountLabel = passwordEditState.accountLabel;
  const password = String($("passwordEditValue")?.value || "");
  const confirmPassword = String($("passwordEditConfirmValue")?.value || "");
  const submitButton = $("passwordEditSubmit");
  if (!userManagementState.writable) {
    setPasswordEditStatus("当前不是 Supabase 可写数据，不能修改密码。", "error");
    return;
  }
  if (!userId || !accountLabel) {
    setPasswordEditStatus("无法识别要修改密码的用户。", "error");
    return;
  }
  if (password.length < 6) {
    setPasswordEditStatus("新密码至少需要 6 位。", "error");
    $("passwordEditValue")?.focus();
    return;
  }
  if (password !== confirmPassword) {
    setPasswordEditStatus("两次输入的密码不一致。", "error");
    $("passwordEditConfirmValue")?.focus();
    return;
  }
  try {
    submitButton.disabled = true;
    submitButton.textContent = "修改中...";
    setPasswordEditStatus("正在写入 Supabase Auth...");
    const res = await window.adminAPI.resetAdminUserPassword({ userId, password });
    const result = res?.result || {};
    if (!res?.ok || result.status === "error" || result.ok === false) {
      setPasswordEditStatus(result.error || res?.error || "修改密码失败", "error");
      return;
    }
    verifyPasswordResetResult(result);
    setPasswordEditStatus("密码已修改。", "success");
    toast("密码已修改");
    closePasswordEditDialog();
    await loadAdminData();
  } catch (err) {
    setPasswordEditStatus(`修改密码失败：${String(err?.message || err)}`, "error");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "确认修改";
  }
}

function providerRuntimeConfigPayload(providerKey) {
  const key = String(providerKey || "").toLowerCase();
  if (key !== "runninghub") throw new Error("Unsupported Provider");
  const apiKey = $("runninghubRuntimeApiKey")?.value.trim() || "";
  return {
    providerKey: "runninghub",
    apiKey,
    updateApiKey: Boolean(apiKey),
    clearApiKey: Boolean($("runninghubRuntimeClearKey")?.checked),
    baseUrl: $("runninghubRuntimeBaseUrl")?.value.trim() || "https://www.runninghub.cn",
    llmBaseUrl: $("runninghubRuntimeLlmBaseUrl")?.value.trim() || "https://llm.runninghub.cn/v1",
    llmModel: $("runninghubRuntimeLlmModel")?.value.trim() || "",
    gptImageEndpoint: $("runninghubRuntimeGptImageEndpoint")?.value.trim() || ""
  };
}

async function saveProviderRuntimeConfig(providerKey) {
  const key = String(providerKey || "").toLowerCase();
  const status = $("providerRuntimeConfigStatus");
  const payload = providerRuntimeConfigPayload(key);
  if (payload.clearApiKey && payload.apiKey) {
    alert("清空 Key 和填写新 Key 不能同时操作。");
    return;
  }
  const providerName = "RunningHub";
  const willChangeKey = payload.clearApiKey ? "清空当前 API Key" : payload.updateApiKey ? "覆盖当前 API Key" : "不修改当前 API Key";
  const confirmed = confirm(`确定保存 ${providerName} 配置？\n${willChangeKey}\n将同步到服务器并加密保存，供在线服务使用；完整 Key 不会回显。`);
  if (!confirmed) return;

  try {
    if (status) status.textContent = "正在保存并同步服务器...";
    const res = await window.adminAPI.setAdminProviderRuntimeConfig(payload);
    const result = res?.result || {};
    if (!res?.ok || result.status === "error" || result.ok === false) {
      if (status) status.textContent = "保存或服务器同步未完成";
      alert(result.error || res?.error || `保存 ${providerName} 配置失败`);
      return;
    }
    if ($("runninghubRuntimeApiKey")) $("runninghubRuntimeApiKey").value = "";
    if ($("runninghubRuntimeClearKey")) $("runninghubRuntimeClearKey").checked = false;
    if(result.serverSync?.synced!==true)throw new Error('服务器未确认同步，不能显示保存成功，请升级后台与服务器');
    if (status) status.textContent = "已保存并同步服务器";
    toast(`${providerName} 配置已保存并同步服务器`);
    await loadAdminData();
    if (key === "runninghub") await checkRunningHubProvider();
  } catch (err) {
    if (status) status.textContent = "保存失败";
    alert(`保存 ${providerName} 配置失败：${String(err?.message || err)}`);
  }
}

async function checkRunningHubProvider() {
  const button = $("checkRunninghubProvider");
  const hint = $("runninghubRuntimeConfigHint");
  if (button) button.disabled = true;
  if (hint) hint.textContent = "检测已保存配置中...";
  try {
    const response = await window.adminAPI.checkAdminRunningHubProviderStatus();
    if (!response?.ok) throw new Error(response?.error || "检测失败");
    const status = response.result;
    renderRunningHubProviderHealth(status);
    if (hint) hint.textContent = !status.configured ? "请先保存 API Key" : status.connected ? "账户连接正常；模型尚未验证" : status.error || "尚未检测";
    // Reload reads the cached result and never submits a second provider request.
    await loadAdminData();
    if (hint) hint.textContent = !status.configured ? "请先保存 API Key" : status.connected ? "账户连接正常；模型尚未验证" : status.error || "尚未检测";
  } catch (err) {
    if (hint) hint.textContent = String(err?.message || err);
  } finally {
    if (button) button.disabled = false;
  }
}

function toDateInputValue(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : "";
}

function stringifyPermissions(value) {
  if (value == null) return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value || "");
  }
}

async function loadOnlineConfig() {
  const res = await window.adminAPI.getOnlineConfig();
  if (!res?.ok) {
    $("onlineConfigStatus").textContent = `配置读取失败：${String(res?.error || "unknown")}`;
    return null;
  }
  const cfg = res.config || {};
  $("onlineSupabaseUrl").value = cfg.supabaseUrl || "";
  $("onlineSecretKey").value = "";
  $("onlineConfigStatus").textContent = cfg.hasSecretKey
    ? `已保存：${cfg.secretPreview || "secret"}`
    : "未保存 Secret Key";
  setGlobalStatus(cfg.hasSecretKey ? "在线管理已配置" : "在线管理未配置");
  return cfg;
}

async function saveOnlineConfig() {
  const res = await window.adminAPI.saveOnlineConfig({
    supabaseUrl: $("onlineSupabaseUrl").value.trim(),
    secretKey: $("onlineSecretKey").value.trim()
  });
  if (!res?.ok) {
    alert(`保存在线配置失败：${String(res?.error || "unknown")}`);
    return;
  }
  $("onlineSecretKey").value = "";
  const cfg = res.config || {};
  $("onlineConfigStatus").textContent = cfg.hasSecretKey
    ? `已保存：${cfg.secretPreview || "secret"}`
    : "未保存 Secret Key";
  setGlobalStatus(cfg.hasSecretKey ? "在线管理已配置" : "在线管理未配置");
  toast("后台连接已保存");
  await loadAdminData();
  if (document.querySelector('.moduleNavButton.active[data-module="compute"]')) await loadComputeData();
}

async function testOnlineConfig() {
  $("onlineConfigStatus").textContent = "测试中...";
  const res = await window.adminAPI.testOnlineConfig();
  if (!res?.ok) {
    $("onlineConfigStatus").textContent = "连接失败";
    alert(`Supabase 连接失败：${String(res?.error || "unknown")}`);
    return;
  }
  $("onlineConfigStatus").textContent = "连接正常";
  toast("Supabase 连接正常");
}

async function copyToClipboard(text, okMsg) {
  const s = String(text || "");
  if (!s.trim()) {
    alert("没有可复制的内容");
    return false;
  }
  try {
    await navigator.clipboard.writeText(s);
    toast(okMsg || "已复制");
    return true;
  } catch {
    alert(s);
    return false;
  }
}

async function init() {
  await loadOnlineConfig();

  $("userSearchInput").addEventListener("input", () => {
    renderUsers(
      userManagementState.usersResult || { records: [] },
      userManagementState.creditsResult || { records: [] }
    );
  });
  $("createAdminUser").addEventListener("click", async () => {
    await createAdminUser();
  });
  $("memberAdjustMode")?.addEventListener("change", () => renderMemberAdjust({ prefill: false }));
  document.querySelectorAll("[data-activity-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      dashboardActivityTab = button.getAttribute("data-activity-tab") === "tasks" ? "tasks" : "ledger";
      renderDashboardRecentActivity();
    });
  });
  $("dashboardActivityViewAll")?.addEventListener("click", () => openActivityDestination());
  $("dashboardRhRefresh")?.addEventListener("click", () => { void refreshDomesticBalance(); });
  $("memberAdjustSubmit")?.addEventListener("click", () => { void submitMemberAdjust(); });
  $("memberAdjustValue")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void submitMemberAdjust();
    }
  });
  $('computeUsageSearch').addEventListener('input',()=>renderComputeUsage());
  $('computeUsageDetailStatus').addEventListener('change',()=>{computeUsageDetail.offset=0;void loadComputeUsageDetail();});
  $('computeUsageDetailRefresh').addEventListener('click',()=>{void loadComputeUsageDetail();});
  $('computeUsageDetailPrevious').addEventListener('click',()=>{if(computeUsageDetail.loading)return;computeUsageDetail.offset=Math.max(0,computeUsageDetail.offset-COMPUTE_USAGE_PAGE_SIZE);void loadComputeUsageDetail();});
  $('computeUsageDetailNext').addEventListener('click',()=>{if(computeUsageDetail.loading)return;computeUsageDetail.offset+=COMPUTE_USAGE_PAGE_SIZE;void loadComputeUsageDetail();});
  $("saveRunninghubRuntimeConfig").addEventListener("click", async () => {
    await saveProviderRuntimeConfig("runninghub");
  });
  $("checkRunninghubProvider").addEventListener("click", checkRunningHubProvider);
  $("refreshDomesticBalance")?.addEventListener("click", () => { void refreshDomesticBalance(); });
  $("saveFeatureCredits")?.addEventListener("click", () => { void saveFeatureCreditForm(); });
  $("saveProfitEstimate")?.addEventListener("click", () => { void saveProfitEstimateSettings(); });
  bindProfitControl();
  $("queryCreditLedger")?.addEventListener("click", () => { void queryLedger(false); });
  $("exportCreditLedger")?.addEventListener("click", () => { void queryLedger(true); });
  $("runQuotaMigration")?.addEventListener("click", () => { void runQuotaMigration(); });
  setInterval(() => {
    if (!document.getElementById("module-ai-services")?.classList.contains("active")) return;
    void checkRunningHubProvider();
  }, 5 * 60 * 1000);

  $("saveOnlineConfig").addEventListener("click", async () => {
    await saveOnlineConfig();
  });

  $("testOnlineConfig").addEventListener("click", async () => {
    await testOnlineConfig();
  });

  $("passwordEditClose").addEventListener("click", closePasswordEditDialog);
  $("passwordEditCancel").addEventListener("click", closePasswordEditDialog);
  $("passwordEditSubmit").addEventListener("click", async () => {
    await submitPasswordEditDialog();
  });
  ["passwordEditValue", "passwordEditConfirmValue"].forEach((id) => {
    $(id).addEventListener("keydown", async (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        await submitPasswordEditDialog();
      }
    });
  });
  $("passwordEditDialog").addEventListener("click", (event) => {
    if (event.target === $("passwordEditDialog")) closePasswordEditDialog();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!$("passwordEditDialog").hidden) closePasswordEditDialog();
    else if (!$("computeUsageDialog").hidden) closeDataDialog("computeUsageDialog");
    else if (!$("creditLedgerDialog").hidden) closeDataDialog("creditLedgerDialog");
    else if (!$("memberAdjustDialog").hidden) closeDataDialog("memberAdjustDialog");
    else closeOpenDrawers();
  });

  document.querySelectorAll("[data-dialog-close]").forEach((button) => {
    button.addEventListener("click", () => closeDataDialog(button.dataset.dialogClose));
  });
  for (const id of ["creditLedgerDialog", "memberAdjustDialog", "computeUsageDialog"]) {
    $(id).addEventListener("click", (event) => { if (event.target === $(id)) closeDataDialog(id); });
    $(id).addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const fields = [...$(id).querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]')];
      const first = fields[0], last = fields[fields.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement.getAttribute("role") === "dialog")) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    });
  }

  document.querySelectorAll("[data-drawer-open]").forEach((el) => {
    el.addEventListener("click", () => openDrawer(el.getAttribute("data-drawer-open") || ""));
  });
  document.querySelectorAll("[data-drawer-close]").forEach((el) => {
    el.addEventListener("click", () => closeDrawer(el.closest(".drawerOverlay")));
  });
  document.querySelectorAll(".drawerOverlay").forEach((overlay) => {
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) closeDrawer(overlay);
    });
  });

  // Dashboard shortcuts: jump to a module, optionally straight into one of
  // its tabs or create drawers.
  document.querySelectorAll("[data-module-link]").forEach((el) => {
    el.addEventListener("click", () => {
      showModule(el.getAttribute("data-module-link") || "dashboard");
      const drawer = el.getAttribute("data-drawer-after");
      if (drawer) openDrawer(drawer);
    });
  });

  $("globalRefresh")?.addEventListener("click", async () => {
    const button = $("globalRefresh");
    button.disabled = true;
    try {
      await loadAdminData();
      if (document.querySelector('.moduleNavButton.active[data-module="compute"]')) await loadComputeData();
      toast("已刷新");
    } finally {
      button.disabled = false;
    }
  });

  document.querySelectorAll(".moduleNavButton[data-module]").forEach((el) => {
    el.addEventListener("click", () => showModule(el.getAttribute("data-module") || "dashboard"));
  });

  await loadAdminData();
}

const FEATURE_PRICE_FIELDS = [
  ["xiaotao_vision", "小桃在线理解（备用固定价）"],
  ["online_chat_turn", "在线对话（备用固定价）"],
  ["prompt_optimize", "提示词优化"],
  ["image_reverse", "图像反推"],
  ["lean_research", "UI 目录分析"],
  ["gpt_image_2_5_economy", "GPT Image 2.5 图生图 / 张"],
  ["gpt_image_2_official", "GPT Image 2 文生图 / 张"],
  ["gpt_image_2_edit", "GPT Image 2 图生图 / 张"],
  ["nano_banana_21", "Nano Banana 2.1 / 张"],
  ["nano_banana_3", "Nano Banana 3 / 张"],
  ["grok_image_official", "Grok 图像 / 张"],
  ["grok_image_g42", "g-4.2 / 张"],
  ["local", "本地"]
];

const TOKEN_ESTIMATE_RESOLUTIONS = ["1k", "2k", "4k"];
const TOKEN_ESTIMATE_QUALITIES = ["low", "medium", "high"];

function renderTokenEstimateFields(table) {
  const host = $("tokenEstimateCredits");
  if (!host) return;
  host.innerHTML = "";
  for (const resolution of TOKEN_ESTIMATE_RESOLUTIONS) {
    for (const quality of TOKEN_ESTIMATE_QUALITIES) {
      const row = document.createElement("div");
      row.className = "row";
      const name = document.createElement("div");
      name.className = "label";
      name.textContent = `文生图预估 ${resolution} / ${quality}`;
      const field = document.createElement("div");
      field.className = "field";
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.step = "1";
      input.dataset.tokenEstimate = `${resolution}:${quality}`;
      const value = table && table[resolution] ? table[resolution][quality] : "";
      input.value = value == null ? "" : String(value);
      field.appendChild(input);
      row.append(name, field);
      host.appendChild(row);
    }
  }
}

function setIfIdle(id, value) {
  const node = $(id);
  if (!node || document.activeElement === node) return;
  node.value = value == null ? "" : String(value);
}

async function loadProfitEstimateSettings() {
  try {
    if (typeof window.adminAPI?.getProfitEstimateSettings !== "function") throw new Error("后台暂不支持毛利估算设置");
    const response = await window.adminAPI.getProfitEstimateSettings();
    if (!response?.ok) throw new Error(response?.error || "读取失败");
    profitEstimateSettings = response.result || null;
    profitEstimateLoadError = false;
    setIfIdle("profitCreditPriceUsd", profitEstimateSettings?.credit_price_usd);
    setIfIdle("profitCreditPriceCny", profitEstimateSettings?.credit_price_cny);
    setIfIdle("profitUsdCny", profitEstimateSettings?.usd_cny);
    setText("profitEstimateStatus", profitReferenceUsd(profitEstimateSettings) != null ? "已读取" : "未设置");
    renderDashboardRecentActivity();
    renderProfitControl();
    return true;
  } catch (error) {
    profitEstimateSettings = null;
    profitEstimateLoadError = true;
    setIfIdle("profitCreditPriceUsd", null);
    setIfIdle("profitCreditPriceCny", null);
    setIfIdle("profitUsdCny", null);
    setText("profitEstimateStatus", String(error?.message || "读取失败"));
    renderDashboardRecentActivity();
    renderProfitControl();
    return false;
  }
}

async function saveProfitEstimateSettings() {
  try {
    if (typeof window.adminAPI?.saveProfitEstimateSettings !== "function") throw new Error("后台暂不支持毛利估算设置");
    const response = await window.adminAPI.saveProfitEstimateSettings({
      credit_price_usd: $("profitCreditPriceUsd")?.value ?? "",
      credit_price_cny: $("profitCreditPriceCny")?.value ?? "",
      usd_cny: $("profitUsdCny")?.value ?? ""
    });
    if (!response?.ok) throw new Error(response?.error || "保存失败");
    profitEstimateSettings = response.result || null;
    profitEstimateLoadError = false;
    setText("profitEstimateStatus", "已保存");
    renderDashboardRecentActivity();
    renderProfitControl();
    void loadProfitSummary();
    if ($("creditLedgerDialog") && !$("creditLedgerDialog").hidden) void queryLedger(false);
  } catch (error) {
    setText("profitEstimateStatus", String(error?.message || "保存失败"));
  }
}

// ---------- 利润率：一个数推导所有价格，仪表盘显示真实流水的利润 ----------
let featureCreditConfigState = null;
let profitSummary = null;
let profitSummaryError = "";
let profitApplyBusy = false;

const PROFIT_PREVIEW_LABELS = {
  prompt_optimize: "提示词优化 / 次",
  image_reverse: "图像反推 / 张",
  lean_research: "UI 目录分析 / 轮",
  gpt_image_2_5_economy: "GPT Image 2.5 图生图 / 张",
  gpt_image_2_official: "GPT Image 2 文生图 / 张",
  gpt_image_2_edit: "GPT Image 2 图生图 / 张",
  nano_banana_21: "Nano Banana 2.1 / 张",
  nano_banana_3: "Nano Banana 3 / 张",
  grok_image_official: "Grok 图像 / 张",
  grok_image_g42: "g-4.2 / 张"
};
const PROFIT_QUALITY_LABELS = { low: "低", medium: "中", high: "高" };

function formatRate(rate) {
  if (rate == null || !Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(1).replace(/\.0$/, "")}%`;
}

function formatMoneyUsd(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "−" : "";
  const small = value !== 0 && Math.abs(value) < 0.01;
  return `${sign}$${Math.abs(value).toFixed(small ? 4 : digits)}`;
}

function approxCny(value) {
  const exchange = Number(profitEstimateSettings?.usd_cny);
  if (value == null || !Number.isFinite(value) || !(exchange > 0)) return "";
  const sign = value < 0 ? "−" : "";
  return `约 ${sign}¥${Math.abs(value * exchange).toFixed(2)}`;
}

function setProfitValue(id, text, negative = false) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("minus", Boolean(negative));
  el.title = text;
}

function setProfitMeta(id, text) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.title = text;
}

// What the form says right now. Unfilled fields fall back to the saved values.
function profitDraft() {
  const settings = profitEstimateSettings || {};
  const read = (id) => {
    const text = String($(id)?.value ?? "").trim();
    const n = Number(text);
    return text !== "" && Number.isFinite(n) ? n : null;
  };
  const perCny = read("profitCreditsPerCny"), usdCny = read("profitUsdCnySimple"), percent = read("profitTargetRate");
  const savedPrice = FoartProfitPricing.creditPriceUsd(settings);
  const savedPerCny = Number(settings.credit_price_cny) > 0 ? 1 / Number(settings.credit_price_cny) : null;
  const priceTouched = perCny != null && usdCny != null && perCny > 0 && usdCny > 0
    && !(savedPerCny != null && Math.abs(perCny - savedPerCny) < 1e-6 && Math.abs(usdCny - Number(settings.usd_cny)) < 1e-9 && savedPrice != null);
  const priceUsd = priceTouched ? 1 / perCny / usdCny : savedPrice;
  return {
    perCny, usdCny, priceUsd, priceTouched,
    rate: percent == null ? null : percent / 100,
    rateValid: percent != null && percent >= 0 && percent <= FoartProfitPricing.MAX_RATE * 100
  };
}

function fillProfitInputs() {
  const settings = profitEstimateSettings || {};
  const config = featureCreditConfigState;
  const price = FoartProfitPricing.creditPriceUsd(settings);
  const cny = Number(settings.credit_price_cny);
  const round = (value, digits) => String(Math.round(value * 10 ** digits) / 10 ** digits);
  if (cny > 0) setIfIdle("profitCreditsPerCny", round(1 / cny, 4));
  if (Number(settings.usd_cny) > 0) setIfIdle("profitUsdCnySimple", settings.usd_cny);
  const target = $("profitTargetRate");
  if (!target || document.activeElement === target || target.dataset.touched === "1") return;
  let rate = settings.target_rate;
  if (rate == null && config && price != null) {
    rate = FoartProfitPricing.rateFromMarkup(config.token_billing?.markup, config.credits_per_usd, price);
  }
  if (rate != null && Number.isFinite(rate) && rate >= 0) target.value = round(Math.min(rate, FoartProfitPricing.MAX_RATE) * 100, 1);
}

function profitPreviewRow(label, cost, now, next, rate) {
  const tr = document.createElement("tr");
  tr.appendChild(textCell(label));
  tr.appendChild(textCell(cost, "num"));
  tr.appendChild(textCell(now, "num"));
  tr.appendChild(textCell(next, `num ${now === next ? "same" : "changed"}`));
  tr.appendChild(textCell(rate, "num"));
  return tr;
}

function currentRateRange(config, price) {
  const rates = [];
  const pricing = FoartProfitPricing;
  const token = pricing.rateFromMarkup(config.token_billing?.markup, config.credits_per_usd, price);
  const online = pricing.rateFromMarkup(config.xiaotao_online?.markup, config.credits_per_usd, price);
  if (token != null) rates.push(token);
  if (online != null) rates.push(online);
  for (const key of Object.keys(PROFIT_PREVIEW_LABELS)) {
    const credits = Number(config.prices?.[key]), cost = Number(config.rh_cost_usd?.[key]);
    if (credits > 0 && cost > 0) rates.push(1 - cost / (credits * price));
  }
  return rates.length ? { low: Math.min(...rates), high: Math.max(...rates), token, online } : null;
}

function renderProfitControl() {
  if (!$("profitControlPanel")) return;
  fillProfitInputs();
  renderProfitActual();
  const config = featureCreditConfigState;
  const body = $("profitPreviewBody");
  const explain = $("profitExplain");
  const message = (text) => {
    if (explain) explain.textContent = text;
    const tr = document.createElement("tr");
    tr.appendChild(Object.assign(textCell(text), { colSpan: 5 }));
    if (body) body.replaceChildren(tr);
  };
  if (!config) {
    setProfitValue("profitRateNow", "—");
    setProfitMeta("profitRateNowMeta", "价格还没读到");
    message("价格还没读到，请先连接后台再刷新。");
    return;
  }
  const draft = profitDraft();
  const savedPrice = FoartProfitPricing.creditPriceUsd(profitEstimateSettings);
  if (savedPrice != null) {
    const range = currentRateRange(config, savedPrice);
    if (range) {
      // Whole-credit rounding lifts single items a little; that is still one rate.
      const same = range.token != null && range.online != null && Math.abs(range.token - range.online) < 0.005 && range.low > range.token - 0.005;
      setProfitValue("profitRateNow", same ? formatRate(range.token) : `${formatRate(range.low)} ~ ${formatRate(range.high)}`, range.low < 0);
      setProfitMeta("profitRateNowMeta", same ? "所有在线功能都不低于这个数" : `图片类约 ${formatRate(range.token)}，小桃对话约 ${formatRate(range.online)}，各项还不一致`);
    }
  } else {
    setProfitValue("profitRateNow", "—");
    setProfitMeta("profitRateNowMeta", "先填右下的积分售价才能算");
  }
  if (draft.priceUsd == null) return message("请先填「1 元能买多少积分」和「1 美元等于多少元」，才能算利润。");
  if (!draft.rateValid) return message("请填想要的利润率，范围 0 到 90。");
  const plan = FoartProfitPricing.planPricing(config, { rate: draft.rate, priceUsd: draft.priceUsd });
  if (!plan) return message("这组数字算不出价格，请检查后重填。");
  const sold = plan.creditsPerUsd * plan.markup;
  if (explain) {
    explain.textContent = `按 ${formatRate(plan.rate)} 的利润率：第三方每收我们 1 美元，向用户扣 ${formatCreditAmount(Math.round(sold * 10) / 10)} 积分，`
      + `相当于收入 ${formatMoneyUsd(sold * plan.priceUsd)}，赚 ${formatMoneyUsd(sold * plan.priceUsd - 1)}。`
      + (plan.changes ? `保存后有 ${plan.changes} 处价格会变。` : "现在的价格已经是这个利润率，不用保存。");
  }
  if (!body) return;
  const rows = [];
  rows.push(profitPreviewRow("小桃对话和看图（按实际用量）", "每 1 美元",
    formatCreditAmount(Math.round(plan.online.perUsdNow * 10) / 10), formatCreditAmount(Math.round(plan.online.perUsdNext * 10) / 10), formatRate(plan.rate)));
  // Three sizes are enough to see the direction; all nine are saved.
  const shown = new Set(["1k:medium", "2k:medium", "2k:high"]);
  for (const item of plan.token.estimates) {
    if (!shown.has(`${item.resolution}:${item.quality}`)) continue;
    rows.push(profitPreviewRow(`文生图 ${item.resolution} · 质量${PROFIT_QUALITY_LABELS[item.quality] || item.quality} / 张（预估）`, "按实际费用",
      formatCreditAmount(item.now), formatCreditAmount(item.next), item.next >= plan.token.capNext ? "到封顶，可能略低" : `约 ${formatRate(plan.rate)}`));
  }
  rows.push(profitPreviewRow("文生图单张最多扣", "—", formatCreditAmount(plan.token.capNow), formatCreditAmount(plan.token.capNext), "—"));
  for (const item of plan.fixed) {
    const label = PROFIT_PREVIEW_LABELS[item.key];
    if (!label) continue;
    rows.push(profitPreviewRow(label, item.costUsd == null ? "未知" : `$${item.costUsd}`,
      formatCreditAmount(item.now), formatCreditAmount(item.next), formatRate(item.rateNext)));
  }
  body.replaceChildren(...rows);
}

function renderProfitActual() {
  const summary = profitSummary;
  const targets = [
    ["profitRateActual", "profitRateActualMeta", "profitMonthActual", "profitMonthActualMeta"],
    ["dashboardProfitRate", "dashboardProfitRateMeta", "dashboardProfitMonth", "dashboardProfitMonthMeta"]
  ];
  const fail = profitSummaryError || (!summary ? "读取中…" : !summary.hasPrice ? "还没填积分售价，算不出收入" : "");
  for (const [rateId, rateMeta, monthId, monthMeta] of targets) {
    if (fail) {
      setProfitValue(rateId, "—");
      setProfitMeta(rateMeta, fail);
      setProfitValue(monthId, "—");
      setProfitMeta(monthMeta, fail);
      continue;
    }
    const month = summary.thisMonth;
    setProfitValue(rateId, month.count ? formatRate(month.rate) : "—", month.rate < 0);
    const target = profitEstimateSettings?.target_rate;
    setProfitMeta(rateMeta, month.count
      ? `${month.key} · ${formatNumber(month.count)} 笔${target != null ? ` · 设定 ${formatRate(target)}` : ""}`
      : `${month.key} 还没有扣分记录`);
    setProfitValue(monthId, month.count ? formatMoneyUsd(month.profit) : "—", month.profit < 0);
    setProfitMeta(monthMeta, month.count
      ? `收入 ${formatMoneyUsd(month.income)} − 成本 ${formatMoneyUsd(month.cost)}${approxCny(month.profit) ? ` · ${approxCny(month.profit)}` : ""}`
      : "本月还没有扣分记录");
  }
  renderDashboardProfitHistory(fail);
}

function renderDashboardProfitHistory(fail) {
  if (!$("dashboardProfitPanel")) return;
  const summary = profitSummary;
  if (fail) {
    for (const id of ["dashboardProfitBest", "dashboardProfitWorst"]) {
      setProfitValue(id, "—");
      setProfitMeta(`${id}Meta`, fail);
    }
    setText("dashboardProfitDays", "");
    setText("dashboardProfitNote", profitSummaryError ? "利润读取失败，请刷新。" : "");
    return;
  }
  const monthMeta = (month) => `${month.key}${month.key === summary.thisMonthKey ? "（本月，未结束）" : ""} · 利润率 ${formatRate(month.rate)}`;
  if (summary.months.length) {
    setProfitValue("dashboardProfitBest", formatMoneyUsd(summary.bestMonth.profit), summary.bestMonth.profit < 0);
    setProfitMeta("dashboardProfitBestMeta", monthMeta(summary.bestMonth));
    setProfitValue("dashboardProfitWorst", formatMoneyUsd(summary.worstMonth.profit), summary.worstMonth.profit < 0);
    setProfitMeta("dashboardProfitWorstMeta", monthMeta(summary.worstMonth));
  } else {
    for (const id of ["dashboardProfitBest", "dashboardProfitWorst"]) {
      setProfitValue(id, "—");
      setProfitMeta(`${id}Meta`, "还没有扣分记录");
    }
  }
  const firstDate = summary.firstAt ? new Date(summary.firstAt) : null;
  const first = firstDate ? `${firstDate.getFullYear()}-${String(firstDate.getMonth() + 1).padStart(2, "0")}-${String(firstDate.getDate()).padStart(2, "0")}` : "";
  setText("dashboardProfitDays", summary.days.length
    ? `按天看：最高 ${summary.bestDay.key} 赚 ${formatMoneyUsd(summary.bestDay.profit)}，最低 ${summary.worstDay.key} 赚 ${formatMoneyUsd(summary.worstDay.profit)}（只算有扣分的 ${summary.days.length} 天）。`
      + `有记录以来共赚 ${formatMoneyUsd(summary.total.profit)}，利润率 ${formatRate(summary.total.rate)}。`
    : "");
  const perCny = Number(profitEstimateSettings?.credit_price_cny) > 0 ? Math.round(1 / Number(profitEstimateSettings.credit_price_cny) * 100) / 100 : null;
  setText("dashboardProfitNote",
    `口径：记录从 ${first || "—"} 开始，共 ${formatNumber(summary.counted)} 笔已扣分的在线任务；收入按现在的积分售价折算${perCny ? `（1 元 = ${perCny} 积分）` : ""}，不是实际到账金额。`
    + `成本是记录里的第三方费用，其中一部分是按价目表估的。`
    + (summary.missingCost ? `另有 ${summary.missingCost} 笔没有成本记录，没算进去。` : "")
    + "赠送的积分、失败退回的任务、支付手续费、服务器和算力节点的开销都不在里面。");
}

async function loadProfitSummary() {
  try {
    if (typeof window.adminAPI?.getProfitSummary !== "function") throw new Error("后台版本过旧，读不到利润");
    const response = await window.adminAPI.getProfitSummary();
    if (!response?.ok) throw new Error(response?.error || "利润读取失败");
    profitSummary = response.result || null;
    profitSummaryError = "";
  } catch (error) {
    profitSummary = null;
    profitSummaryError = String(error?.message || "利润读取失败");
  }
  renderProfitActual();
}

function hideProfitConfirm() {
  const box = $("profitConfirm");
  if (box) box.hidden = true;
}

// Step one: say exactly what will change and wait for the in-page confirm.
function askApplyProfitRate() {
  if (profitApplyBusy) return;
  const draft = profitDraft();
  const config = featureCreditConfigState;
  if (!config) return setText("profitApplyStatus", "价格还没读到，请刷新后再试");
  if (draft.priceUsd == null) return setText("profitApplyStatus", "请先填积分售价和汇率");
  if (!draft.rateValid) return setText("profitApplyStatus", "利润率请填 0 到 90");
  const plan = FoartProfitPricing.planPricing(config, { rate: draft.rate, priceUsd: draft.priceUsd });
  if (!plan) return setText("profitApplyStatus", "这组数字算不出价格");
  const saved = profitEstimateSettings?.target_rate;
  if (!plan.changes && !draft.priceTouched && saved != null && Math.abs(saved - draft.rate) < 1e-9) {
    hideProfitConfirm();
    return setText("profitApplyStatus", "价格已经是这个利润率，没有要保存的");
  }
  setText("profitApplyStatus", "");
  setText("profitConfirmText", plan.changes
    ? `利润率改成 ${formatRate(plan.rate)}，有 ${plan.changes} 处价格会变（见上表绿色数字）。保存后新任务马上按新价格扣分，已经扣过的不变。`
    : `价格不用变，只记下利润率 ${formatRate(plan.rate)} 和积分售价。`);
  $("profitConfirm").hidden = false;
}

async function applyProfitRate() {
  if (profitApplyBusy) return;
  const draft = profitDraft();
  if (draft.priceUsd == null || !draft.rateValid) return;
  profitApplyBusy = true;
  hideProfitConfirm();
  const button = $("applyProfitRate");
  if (button) button.disabled = true;
  setText("profitApplyStatus", "保存中…");
  try {
    // Prices are derived from the config as it is on the server right now.
    const fresh = await window.adminAPI.getFeatureCreditAdmin();
    const current = fresh?.result || fresh;
    if (fresh?.ok === false || !current?.configRevision || current?.error) throw new Error(current?.error || "读取最新价格失败，没有保存");
    const plan = FoartProfitPricing.planPricing(current.config, { rate: draft.rate, priceUsd: draft.priceUsd });
    if (!plan) throw new Error("这组数字算不出价格，没有保存");
    const settings = profitEstimateSettings || {};
    const perCny = draft.priceTouched ? draft.perCny : null;
    const estimate = await window.adminAPI.saveProfitEstimateSettings({
      credit_price_usd: draft.priceUsd,
      credit_price_cny: perCny ? 1 / perCny : settings.credit_price_cny ?? "",
      usd_cny: draft.priceTouched ? draft.usdCny : settings.usd_cny ?? "",
      target_rate: draft.rate
    });
    if (!estimate?.ok) throw new Error(estimate?.error || "利润率保存失败");
    profitEstimateSettings = estimate.result || null;
    profitEstimateLoadError = false;
    if (plan.changes) {
      const saved = await window.adminAPI.saveFeatureCreditAdmin({ config_revision: current.configRevision, ...FoartProfitPricing.planToConfigPatch(plan) });
      if (!saved?.ok) throw new Error(`利润率记下了，但价格没更新：${saved?.error || "保存失败"}`);
    }
    featureCreditConfigRevision = null;
    const target = $("profitTargetRate");
    if (target) delete target.dataset.touched;
    await Promise.all([renderFeatureCreditAdmin(), loadProfitEstimateSettings(), loadProfitSummary()]);
    setText("profitApplyStatus", plan.changes ? `已保存，${plan.changes} 处价格已按 ${formatRate(plan.rate)} 更新` : "已保存");
    toast("利润率已保存");
  } catch (error) {
    setText("profitApplyStatus", String(error?.message || "保存失败"));
  } finally {
    profitApplyBusy = false;
    if (button) button.disabled = false;
  }
}

function bindProfitControl() {
  for (const id of ["profitTargetRate", "profitCreditsPerCny", "profitUsdCnySimple"]) {
    $(id)?.addEventListener("input", () => {
      if (id === "profitTargetRate") $(id).dataset.touched = "1";
      hideProfitConfirm();
      setText("profitApplyStatus", "");
      renderProfitControl();
    });
  }
  $("applyProfitRate")?.addEventListener("click", askApplyProfitRate);
  $("profitConfirmYes")?.addEventListener("click", () => { void applyProfitRate(); });
  $("profitConfirmNo")?.addEventListener("click", hideProfitConfirm);
  $("dashboardProfitAdjust")?.addEventListener("click", () => {
    showModule("ai-services");
    requestAnimationFrame(() => $("profitTargetRate")?.focus());
  });
}

function renderFeaturePriceFields(prices) {
  const host = $("featureCreditPrices");
  if (!host) return;
  host.innerHTML = "";
  for (const [key, label] of FEATURE_PRICE_FIELDS) {
    const row = document.createElement("div");
    row.className = "row";
    const name = document.createElement("div");
    name.className = "label";
    name.textContent = label;
    const field = document.createElement("div");
    field.className = "field";
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.dataset.featurePrice = key;
    input.value = prices && prices[key] != null ? String(prices[key]) : "";
    if (key === "local") input.readOnly = true;
    field.appendChild(input);
    row.append(name, field);
    host.appendChild(row);
  }
}

let featureCreditConfigRevision = null;
async function renderFeatureCreditAdmin() {
  const status = $("featureCreditStatus");
  if (!$("featureCreditPanel") || typeof window.adminAPI?.getFeatureCreditAdmin !== "function") return;
  try {
    const response = await window.adminAPI.getFeatureCreditAdmin();
    if (response?.ok === false) throw new Error("余额读取失败");
    const result = response?.result || response;
    if (!result?.configRevision || result?.error) throw new Error(result?.error || "积分配置版本读取失败");
    if (!featureCreditConfigRevision || !$('featureCreditPanel')?.contains(document.activeElement)) featureCreditConfigRevision = result.configRevision;
    const config = result?.config || {};
    featureCreditConfigState = result?.config || null;
    renderProfitControl();
    const prices = config.prices || {
      xiaotao_vision: 4, online_chat_turn: 4, prompt_optimize: 4, image_reverse: 4,
      lean_research: 14, gpt_image_2_5_economy: 20, gpt_image_2_official: 4, gpt_image_2_edit: 11, nano_banana_21: 13, nano_banana_3: 26, grok_image_official: 8, grok_image_g42: 6, local: 0
    };
    renderFeaturePriceFields(prices);
    const token = config.token_billing || {};
    const routes = config.gpt_image || {};
    renderTokenEstimateFields(token.estimate_credits || {});
    setIfIdle("featureCreditPerUsd", config.credits_per_usd ?? 211);
    setIfIdle("featureCreditMarkup", token.markup ?? 2);
    setIfIdle("featureCreditSettleCap", token.settle_cap_credits ?? 40);
    setIfIdle("featureCreditTextEndpoint", routes.text_endpoint || "");
    setIfIdle("featureCreditImageEndpoint", routes.image_endpoint || "");
    setIfIdle("featureCreditFallbackTextEndpoint", routes.fallback_text_endpoint || "");
    setIfIdle("featureCreditFallbackImageEndpoint", routes.fallback_image_endpoint || "");
    setIfIdle("featureCreditTextModel", routes.text_model || "");
    setIfIdle("featureCreditImageModel", routes.image_model || "");
    setIfIdle("featureCreditOfficialModel", routes.official_model || "");
    setIfIdle("featureCreditTokenMarkers", Array.isArray(routes.token_markers) ? routes.token_markers.join(",") : "");
    if ($("featureCreditLowBalance") && document.activeElement !== $("featureCreditLowBalance")) {
      $("featureCreditLowBalance").value = config.low_balance_usd ?? 2;
    }
    if ($("featureCreditLowBalanceCny") && document.activeElement !== $("featureCreditLowBalanceCny")) {
      $("featureCreditLowBalanceCny").value = config.low_balance_cny ?? 15;
    }
    if ($("featureCreditBalanceTtl") && document.activeElement !== $("featureCreditBalanceTtl")) {
      $("featureCreditBalanceTtl").value = String(Math.max(1, Math.round(Number(config.balance_ttl_seconds || 600) / 60)));
    }
    if ($("featureCreditStalePolicy") && document.activeElement !== $("featureCreditStalePolicy")) {
      $("featureCreditStalePolicy").value = config.stale_balance_policy === "block" ? "block" : "allow";
    }
    if ($("featureCreditCny") && document.activeElement !== $("featureCreditCny")) {
      $("featureCreditCny").value = config.credits_to_cny == null ? "" : String(config.credits_to_cny);
    }
    const balance = result?.domesticBalance || {};
    const low = result?.lowBalance || {};
    const currency = String(balance.currency || "").toUpperCase();
    const usd = balance.remainMoney == null || balance.remainMoney === "" || (currency && currency !== "USD")
      ? null
      : formatUsdAmount(balance.remainMoney);
    const balanceError = result?.error || result?.balanceError;
    const money = balanceError ? "读取失败" : usd ? `${usd} USD` : (balance.remainMoney == null || balance.remainMoney === "" ? "未检测" : "—");
    const cost = result?.estimatedRhCostUsd == null ? "暂无" : `${formatUsdAmount(result.estimatedRhCostUsd) || result.estimatedRhCostUsd} USD`;
    renderSettingRows("featureCreditOpsRows", [
      { label: "国内站余额", value: money },
      { label: "流水估算 RH 成本", value: cost },
      { label: "低余额阈值", value: `${config.low_balance_usd ?? 2} USD` },
      { label: "上次检测", value: balance.checkedAt ? formatDateTime(balance.checkedAt) : "尚未检测" },
      { label: "缓存", value: low.stale ? "缓存已过期" : "有效" }
    ], "尚未检测");
    const warning = $("rhLowBalanceWarning");
    const warningText = $("rhLowBalanceWarningText");
    const warningTitle = warning?.querySelector(".tipTitle");
    const moneyNumber = usd ? Number(balance.remainMoney) : null;
    const tone = low.stale ? "stale" : moneyNumber != null && moneyNumber < 2 ? "danger" : moneyNumber != null && moneyNumber < 5 ? "warning" : (low.blocked ? "danger" : "ok");
    if (warning) {
      warning.hidden = tone === "ok";
      warning.classList.toggle("danger", tone === "danger");
      warning.classList.toggle("warning", tone === "warning" || tone === "stale");
    }
    if (warningTitle) {
      warningTitle.textContent = tone === "warning" ? "国内站余额接近阈值" : tone === "stale" ? "国内站余额缓存已过期" : "国内站余额低于阈值";
    }
    if (warningText) {
      warningText.textContent = tone === "warning"
        ? `当前 ${usd} USD，低于 5 USD 警告线，暂不阻断新的云任务。`
        : tone === "stale"
          ? (low.blocked
            ? "缓存已过期，已阻断新云任务。不扣积分，本地任务不受影响。"
            : "缓存已过期。当前策略是放行并告警，不阻断新的云任务。")
          : `当前 ${usd || "—"} USD，低于 2 USD。新的云任务会拒绝，不扣积分，本地任务不受影响。`;
    }
    if (balanceError && warning) warning.hidden = true;
    renderDashboardRhCard(balanceError ? { state: "error", message: balanceError } : { state: "ready", domesticBalance: balance, lowBalance: low });
    if (status) status.textContent = balanceError || "已读取";
    return !balanceError;
  } catch (err) {
    featureCreditConfigRevision = null;
    if (status) status.textContent = "余额读取失败";
    renderDashboardRhCard({ state: "error", message: "余额读取失败" });
    return false;
  }
}

async function saveFeatureCreditForm() {
  const status = $("featureCreditStatus");
  if (!featureCreditConfigRevision) {
    if (status) status.textContent = "请先成功读取最新积分配置再保存";
    return;
  }
  const prices = {};
  document.querySelectorAll("[data-feature-price]").forEach((input) => {
    prices[input.dataset.featurePrice] = input.value;
  });
  const estimate = {};
  document.querySelectorAll("[data-token-estimate]").forEach((input) => {
    const [resolution, quality] = String(input.dataset.tokenEstimate || "").split(":");
    if (!resolution || !quality) return;
    estimate[resolution] = estimate[resolution] || {};
    estimate[resolution][quality] = input.value;
  });
  try {
    const response = await window.adminAPI.saveFeatureCreditAdmin({
      config_revision: featureCreditConfigRevision,
      prices,
      credits_to_cny: $("featureCreditCny")?.value ?? "",
      low_balance_usd: $("featureCreditLowBalance")?.value ?? "",
      low_balance_cny: $("featureCreditLowBalanceCny")?.value ?? "",
      balance_ttl_seconds: Math.round(Number($("featureCreditBalanceTtl")?.value || 10) * 60),
      stale_balance_policy: $("featureCreditStalePolicy")?.value || "allow",
      credits_per_usd: $("featureCreditPerUsd")?.value ?? "",
      token_billing: {
        markup: $("featureCreditMarkup")?.value ?? "",
        settle_cap_credits: $("featureCreditSettleCap")?.value ?? "",
        estimate_credits: estimate
      },
      gpt_image: {
        text_endpoint: $("featureCreditTextEndpoint")?.value ?? "",
        image_endpoint: $("featureCreditImageEndpoint")?.value ?? "",
        fallback_text_endpoint: $("featureCreditFallbackTextEndpoint")?.value ?? "",
        fallback_image_endpoint: $("featureCreditFallbackImageEndpoint")?.value ?? "",
        text_model: $("featureCreditTextModel")?.value ?? "",
        image_model: $("featureCreditImageModel")?.value ?? "",
        official_model: $("featureCreditOfficialModel")?.value ?? "",
        token_markers: String($("featureCreditTokenMarkers")?.value || "").split(",").map((item) => item.trim()).filter(Boolean)
      }
    });
    if (!response?.ok) throw new Error(response?.error || "保存失败");
    if (status) status.textContent = "已保存";
    featureCreditConfigRevision = null;
    await renderFeatureCreditAdmin();
  } catch (err) {
    if (status) status.textContent = String(err?.message || err);
  }
}

function ledgerQueryPayload() {
  return {
    user: $("ledgerUser")?.value || "",
    feature: $("ledgerFeature")?.value || "",
    status: $("ledgerStatus")?.value || "",
    from: $("ledgerFrom")?.value || "",
    to: $("ledgerTo")?.value || ""
  };
}

let ledgerQuerySequence = 0;
function showLedgerMessage(message) {
  const row = document.createElement("tr");
  const cell = textCell(message);
  cell.colSpan = 9;
  row.appendChild(cell);
  $("creditLedgerBody").replaceChildren(row);
}

async function queryLedger(download) {
  const sequence = ++ledgerQuerySequence;
  const payload = ledgerQueryPayload();
  setText("creditLedgerTarget", payload.user ? `用户：${payload.user}` : "全部用户");
  showLedgerMessage("读取中...");
  const status = $("ledgerStatusText");
  if (status) status.textContent = "读取中...";
  try {
    const response = await window.adminAPI.queryCreditLedger(payload);
    if (sequence !== ledgerQuerySequence) return;
    if (!response?.ok) throw new Error(response?.error || "查询失败");
    const result = response.result || {};
    const records = result.records || [];
    const body = $("creditLedgerBody");
    if (body) {
      body.innerHTML = "";
      if (!records.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 9;
        td.textContent = "没有匹配的流水";
        tr.appendChild(td);
        body.appendChild(tr);
      } else {
        for (const row of records) {
          const tr = document.createElement("tr");
          const stamp = activityStamp(row.created_at);
          const time = document.createElement("td");
          time.textContent = stamp.text;
          time.title = stamp.title;
          tr.appendChild(time);
          tr.appendChild(Object.assign(document.createElement("td"), { textContent: row.user_email_or_account || "" }));
          const featureCell = document.createElement("td");
          featureCell.textContent = row.feature || "";
          const details = row.pricing_details && typeof row.pricing_details === "object" ? row.pricing_details : {};
          const tokens = details.token_usage && typeof details.token_usage === "object" ? details.token_usage : null;
          const hint = [
            row.pricing_source || details.pricing_source || "",
            details.third_party_consume_money != null && details.third_party_consume_money !== "" ? `USD ${details.third_party_consume_money}` : "",
            tokens && tokens.total_tokens != null ? `tokens ${tokens.total_tokens}` : "",
            details.capped || details.settle_capped ? "已封顶" : "",
            details.usage_missing ? "缺少费用，按预估扣" : ""
          ].filter(Boolean).join(" · ");
          if (hint) featureCell.title = hint;
          tr.appendChild(featureCell);
          tr.appendChild(Object.assign(document.createElement("td"), { textContent: row.model || "" }));
          const statusCell = document.createElement("td");
          statusCell.appendChild(ledgerStatusBadge(row.status));
          tr.appendChild(statusCell);
          const credit = document.createElement("td");
          credit.className = "num";
          credit.appendChild(ledgerCreditNode(row));
          tr.appendChild(credit);
          const cost = document.createElement("td");
          cost.className = "num";
          cost.textContent = formatLedgerCostUsd(row.rh_cost_usd);
          if (row.rh_cost_usd != null && row.rh_cost_usd !== "") cost.title = `${row.rh_cost_usd} USD（可能为估算）`;
          tr.appendChild(cost);
          const estimate = estimatedLedgerMargin(row);
          tr.appendChild(estimatedUsdCell(estimate?.income));
          tr.appendChild(estimatedUsdCell(estimate?.margin));
          body.appendChild(tr);
        }
      }
    }
    if (status) status.textContent = download ? `已导出 ${records.length} 笔` : `${records.length} 笔`;
    if (download && result.csv) {
      const blob = new Blob([result.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "credit-ledger.csv";
      link.click();
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    if (sequence !== ledgerQuerySequence) return;
    showLedgerMessage("流水读取失败，请重试");
    if (status) status.textContent = String(err?.message || err);
  }
}

async function runQuotaMigration() {
  const status = $("quotaMigrationStatus");
  const batchId = String($("quotaMigrationBatch")?.value || "").trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(batchId)) {
    if (status) status.textContent = "批次号只能包含字母、数字、下划线和短横线";
    return;
  }
  if (!confirm(`把旧的剩余次数按理解单价向上取整迁入积分？\n批次 ${batchId}。失败会整批回滚。`)) return;
  try {
    const response = await window.adminAPI.migrateGrokQuotaToCredits({
      batchId,
      price: $("quotaMigrationPrice")?.value || null
    });
    if (!response?.ok) throw new Error(response?.error || "迁移失败");
    const result = response.result || {};
    if (status) status.textContent = `${result.status || "完成"} · 入账 ${result.credits_added ?? ""}`;
  } catch (err) {
    if (status) status.textContent = String(err?.message || err);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  init().catch((e) => alert(String(e?.message || e)));
});
