"use strict";

const packageCriteria = [
  ["R1", "题意明确", "研究对象、条件、单位和核心交付物有明确含义。"],
  ["R2", "离线可解", "随包数据、预装工具或实验回放能支撑一条完成核心任务的离线路线。"],
  ["R3", "结果可核验", "参考答案、独立数据或可信原始记录能验证最终结果，并与题定对象和条件相符。"],
  ["R4", "题面与判分一致", "所有影响得分的科学要求均有公开说明，每项核心交付物都有对应检查。"],
  ["R5", "二元规则明确", "科学检查、数值容差、并列和等价答案有明确准则，全部通过得 1。"],
  ["R6", "自主探索空间", "研究方法、证据选择或实验方案中至少有一项实质性的自主决策。"],
];

const domainCriteria = [
  ["D1", "科研价值", "结论对应具体的科研判断或材料决策。", "scientifically_grounded · scope"],
  ["D2", "科学推理深度", "得出核心结果需要整合证据、推断机制或解决实质性的建模问题。", "essential_difficulty · agentic"],
  ["D4", "捷径抵抗", "题目不能靠机械枚举、直接查表或简单基线稳定做对。", "novel · anti_cheat_robustness · graded_instances_discriminate"],
  ["D5", "Difficulty · 难度", "已运行的题按最新版二元评分判断。任一模型得 1 即标 ×，需要加难。均未满分则标 √。未运行的题按设计和已有基线初评。", "difficult · essential_difficulty · difficulty_explanation_quality"],
];

const labels = {
  pass: "已通过",
  fail: "未通过",
  pending: "待核验",
  observed: "有部分证据",
  historical: "历史记录",
  review: "需复核",
};
const unknown = {status: "pending", detail: "未找到本项正式领域评审记录。"};
const noTasksLabel = "尚未提供题目";
const {tasks, teams, asOf} = window.MMB_ADMISSION;
const taskByKey = new Map(tasks.map(task => [task.key, task]));
const teamTasks = new Map(teams.map(team => [
  team.name, tasks.filter(task => task.team === team.name)
    .sort((a, b) => a.revision - b.revision || a.id.localeCompare(b.id, "en", {numeric: true})),
]));
const state = {team: "all", taskState: "all", run: "all", query: ""};
const expanded = new Set(teams.map(t => t.name));
const initialColumn = window.matchMedia("(max-width: 820px)").matches ? 5 : 0;
let visibleColumn = initialColumn;

const byId = id => document.getElementById(id);
function el(tag, className = "", content) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content !== undefined) item.textContent = content;
  return item;
}
function append(parent, ...items) {
  parent.append(...items);
  return parent;
}
function badge(status, title = labels[status]) {
  return el("span", `pill ${status}`, title);
}
function statsFor(group) {
  const revision = group.filter(t => t.revision).length;
  return {total: group.length, revision, retained: group.length - revision, run: group.filter(t => t.runs.length).length};
}
const stageLabels = ["Ⅰ 题包校验", "Ⅱ 可运行性", "Ⅲ 领域评审"];
const stageOutcomes = [...stageLabels, "完成三关"];
const stageChecks = [
  task => packageCriteria.map(([id]) => task.rubrics[id]),
  task => [task.static, task.similarity, ...Object.values(task.execution)],
  task => [...domainCriteria.map(([id]) => task.domain[id] || unknown), task.baseline, runStatus(task)],
];
function runStatus(task) {
  const finished = task.runs.filter(r => r.exit === 0 && !r.timeout).length;
  return task.runs.length
    ? {status: finished ? "pass" : "review", detail: `${task.runs.length} 次运行，${finished} 次正常结束。`}
    : {status: "pending", detail: "暂无正式运行记录。"};
}
function taskProgress(task) {
  for (const [position, checks] of stageChecks.entries()) {
    const items = checks(task);
    const passed = items.filter(item => item.status === "pass").length;
    if (passed < items.length || position === 0 && task.revision) {
      return {position, value: (position + passed / items.length) * 100 / 3};
    }
  }
  return {position: 3, value: 100};
}
function taskPosition(task) {
  return taskProgress(task).position;
}
function countByStage(group) {
  const counts = stageOutcomes.map(() => 0);
  for (const task of group) counts[taskPosition(task)]++;
  return counts;
}
function progressBar(group) {
  const computed = group.reduce((sum, task) => sum + taskProgress(task).value, 0) / group.length;
  const percent = Math.floor(computed + 1e-9);
  const rail = el("span", "progress-rail");
  rail.setAttribute("aria-hidden", "true");
  const fill = el("span", "progress-fill");
  fill.style.width = computed + "%";
  rail.append(fill, el("i", "progress-milestone first"), el("i", "progress-milestone second"));
  const bar = append(el("span", "progress-block"), rail, el("span", "progress-value", `${percent}%`));
  bar.title = `准入进度 ${percent}%。只累计已通过的前置关卡和当前关卡的通过项。`;
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", bar.title);
  return bar;
}
function progressCell(task) {
  const position = taskPosition(task);
  const label = position === 3 ? "三关完成" : task.revision ? "Ⅰ 返修中" : stageLabels[position];
  const button = append(el("button", "progress-button"), progressBar([task]), el("span", "progress-caption", label));
  button.type = "button";
  button.title = `${label}。点击查看检查记录。`;
  button.setAttribute("aria-label", `${task.id} ${label}，查看进度`);
  button.onclick = () => openDetails(task.key, Math.min(position, 2));
  return button;
}
function selectTeam(team, focusMenu = false) {
  state.team = team;
  if (team !== "all") expanded.add(team);
  render();
  if (focusMenu) byId("team-nav").querySelector("[aria-current=true]")?.focus();
}
function renderNavigation() {
  const nav = byId("team-nav");
  nav.replaceChildren();
  const options = [["all", "所有团队", tasks.length], ...teams.map(t => [t.name, t.name, teamTasks.get(t.name).length])];
  for (const [key, name, count] of options) {
    const button = append(el("button", "team-button"), el("span", "", name), el("span", "team-number", key !== "all" && count === 0 ? noTasksLabel : count));
    button.type = "button";
    button.setAttribute("aria-current", String(state.team === key));
    button.onclick = () => selectTeam(key, true);
    nav.append(button);
  }
  byId("team-select").value = state.team;
}
function openTaskList({team = "all", taskState = "all", run = "all", column = initialColumn} = {}) {
  Object.assign(state, {team, taskState, run, query: ""});
  if (team !== "all") expanded.add(team);
  visibleColumn = column;
  syncFilters();
  render();
  byId("workspace-title").focus();
}
function renderCards() {
  const data = statsFor(tasks);
  const cards = [
    ["total", "累计收题", "全部已提交题包", {}],
    ["retained", "已入库", "当前题包归档状态", {taskState: "retained"}],
    ["revision", "返修中", "待补充或更新题包", {taskState: "revision"}],
    ["run", "已有运行记录", `占累计收题 ${data.total ? Math.round(data.run / data.total * 100) : 0}%`, {run: "recorded"}],
  ];
  byId("overview").replaceChildren(...cards.map(([key, label, note, filter]) => {
    const b = append(el("button", "stat"), el("span", "", label), el("strong", "", data[key]), el("small", "stat-note", note));
    b.type = "button";
    const active = state.team === "all" && !state.query && state.taskState === (filter.taskState ?? "all") && state.run === (filter.run ?? "all");
    b.setAttribute("aria-pressed", String(active));
    b.onclick = () => openTaskList(filter);
    return b;
  }));
}
function stageMeter(counts, scale) {
  const bar = el("span", "stage-meter");
  const description = stageOutcomes.map((label, index) => `${label} ${counts[index]} 道`).join("，");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", description);
  bar.title = description;
  counts.forEach((count, index) => {
    if (!count) return;
    const segment = el("span", `stage-tone-${index}`);
    segment.style.width = `${count / scale * 100}%`;
    bar.append(segment);
  });
  return bar;
}
function priorityItem(text, action, filter) {
  const button = el("button", "text-button", action);
  button.type = "button";
  button.onclick = () => openTaskList(filter);
  return append(el("li"), el("span", "", text), button);
}
function renderAstraTarget() {
  const target = 25;
  const scored = tasks.filter(task => task.runs.some(run => run.model === "Astra" && [0, 1].includes(run.resultReward)));
  const passed = scored.filter(task => task.runs.some(run => run.model === "Astra" && run.resultReward === 1)).length;
  const rate = scored.length ? passed * 100 / scored.length : null;
  const actual = rate === null ? "暂无结果" : `${rate.toFixed(1)}%`;
  const status = rate === null ? "暂无数据" : rate < target ? "已达目标" : "未达目标";
  const tone = rate === null ? "pending" : rate < target ? "pass" : "review";
  byId("astra-metric").append(el("strong", "", actual), badge(tone, status));
  byId("astra-count").textContent = scored.length ? `${passed} / ${scored.length} 道获满分 · 最新二元复判` : "等待 Astra 二元复判结果";

  const chart = byId("astra-chart");
  chart.style.setProperty("--target-line", `${target}%`);
  const fill = el("span", "target-fill");
  fill.style.width = `${rate ?? 0}%`;
  const track = append(el("div", "target-track"), fill, el("span", "target-marker"));
  track.setAttribute("role", "img");
  track.setAttribute("aria-label", `当前 ${actual}，目标低于 ${target}%`);
  chart.append(append(el("div", "target-chart-head"), el("strong", "", `目标 < ${target}%`),
    ...(rate > target ? [el("span", "summary-note", `高于目标线 ${(rate - target).toFixed(1)} 个百分点`)] : [])),
  track, append(el("div", "target-scale"), el("span", "", "0%"), el("span", "", `${target}%`), el("span", "", "100%")));
}
function renderSummary() {
  const stageCounts = countByStage(tasks);
  const submissions = teams.filter(team => teamTasks.get(team.name).length);
  const waiting = tasks.filter(task => taskPosition(task) === 1 && [task.execution.oracle, task.execution.nop].some(check => check.status === "pending")).length;
  const hardening = tasks.filter(task => task.runs.length && task.harder.status === "fail").length;
  byId("executive-intro").textContent = `已收到 ${submissions.length} / ${teams.length} 个团队的题包。本页汇总题目入库、三关准入和正式运行进度。`;
  const legend = append(el("ul", "stage-legend"), ...stageOutcomes.map((label, index) => {
    const marker = el("span", `stage-swatch stage-tone-${index}`);
    marker.setAttribute("aria-hidden", "true");
    return append(el("li"), marker, el("span", "", label), el("strong", "", stageCounts[index]));
  }));
  byId("stage-chart").append(stageMeter(stageCounts, Math.max(tasks.length, 1)), legend);
  const priorities = byId("priorities");
  if (waiting) priorities.append(priorityItem(`第二关有 ${waiting} 道题待补 Oracle 或 NOP 执行记录。`, "查看第二关", {taskState: "feasibility", column: 12}));
  if (hardening) priorities.append(priorityItem(`已运行题目中有 ${hardening} 道至少一个模型拿到满分，需要加难。`, "查看加难清单", {taskState: "difficulty", run: "recorded", column: 17}));
  if (!priorities.children.length) priorities.append(el("li", "", "当前没有待补执行记录或需要加难的已运行题目。"));

  const scale = Math.max(1, ...teams.map(team => teamTasks.get(team.name).length));
  byId("team-summary").append(...teams.map(team => {
    const group = teamTasks.get(team.name);
    const totals = statsFor(group);
    const button = el("button", "text-button team-detail", team.name);
    button.type = "button";
    button.onclick = () => openTaskList({team: team.name});
    const heading = append(el("th"), button);
    heading.scope = "row";
    const stage = group.length ? stageMeter(countByStage(group), scale) : el("span", "summary-note", noTasksLabel);
    return append(el("tr"), heading, append(el("td", "team-stage"), stage),
      el("td", "", totals.total), el("td", "", totals.revision), el("td", "", totals.run));
  }));
}
function syncFilters() {
  byId("state").value = state.taskState;
  byId("run-filter").value = state.run;
  byId("query").value = state.query;
}
function matches(task) {
  const query = state.query.trim().toLocaleLowerCase();
  if (query && ![task.id, task.title, task.field, task.team, task.source ?? ""].some(s => s.toLocaleLowerCase().includes(query))) return false;
  if (state.taskState === "revision" && !task.revision) return false;
  if (state.taskState === "retained" && task.revision) return false;
  if (state.taskState === "feasibility" && taskPosition(task) !== 1) return false;
  if (state.taskState === "difficulty" && task.harder.status !== "fail") return false;
  if (state.run === "recorded" && !task.runs.length) return false;
  if (state.run === "unrecorded" && task.runs.length) return false;
  return true;
}
function statusCell(task, stage, label, item, short = labels[item.status], binary = false) {
  if (binary) short = item.status === "pass" ? "√" : "×";
  const button = append(el("button", "cell-button"), badge(item.status, short));
  button.type = "button";
  button.title = `${label} · ${item.detail}`;
  button.setAttribute("aria-label", `${task.id} ${label} ${short}`);
  button.onclick = () => openDetails(task.key, stage, label);
  return append(el("td", "check-cell"), button);
}
function createRow(task) {
  const row = el("tr");
  const title = el("button", "task-link", task.title);
  title.type = "button";
  title.onclick = () => openDetails(task.key);
  const received = el("td", "", task.received?.slice(0, 10) || "未记录");
  if (task.receivedNote) received.title = `${task.received} · ${task.receivedNote}`;
  else if (task.imported) received.title = `Portal 入库 ${task.imported}；原始收件日期未记录`;
  append(row, append(el("td", "sticky-task"), title),
    el("td", "task-code-cell", task.id), el("td", "", task.team), el("td", "", task.field), received,
    append(el("td", "progress-cell"), progressCell(task)));
  for (const [id, name] of packageCriteria) row.append(statusCell(task, 0, id + " " + name, task.rubrics[id], undefined, true));
  for (const [name, item] of [["Static Check", task.static], ["Similarity Check", task.similarity],
    ["Sandbox Build", task.execution.build], ["Oracle", task.execution.oracle], ["NOP", task.execution.nop]]) {
    row.append(statusCell(task, 1, name, item, item.status === "pending" ? "未执行" :
      name === "Sandbox Build" && item.status === "pass" ? "已运行" : labels[item.status]));
  }
  for (const [id, name] of domainCriteria) row.append(statusCell(task, 2, id + " " + name, task.domain[id] || unknown, undefined, true));
  row.append(
    statusCell(task, 2, "Human Baseline", task.baseline, task.baseline.status === "pending" ? "未登记" : labels[task.baseline.status]),
    statusCell(task, 2, "RUN_STATUS", runStatus(task), task.runs.length ? `${task.runs.length} 次运行` : "未运行"),
    statusCell(task, 2, "是否需要加难", task.harder, {fail: "需要加难", review: "待评估"}[task.harder.status] ?? "暂不加难"),
  );
  return row;
}
function headerCell(text, colSpan = 1, rowSpan = 1, className = "") {
  const header = el("th", className, text);
  header.colSpan = colSpan;
  header.rowSpan = rowSpan;
  header.scope = colSpan > 1 ? "colgroup" : "col";
  return header;
}
function tableHeader() {
  const primary = append(el("tr"), headerCell("题目信息", 5),
    headerCell("准入进度", 1, 3), headerCell("Ⅰ Task Package Validation", 6, 1, "head-i"),
    headerCell("Ⅱ Feasibility Check", 5, 1, "head-ii"), headerCell("Ⅲ Domain Review", domainCriteria.length + 3, 1, "head-iii"));
  const secondary = append(el("tr"),
    ...["题目名", "编号", "团队", "领域", "获取日期"].map((name, i) => headerCell(name, 1, 2, i ? "" : "sticky-task")),
    ...packageCriteria.map(([id, name]) => headerCell(id + " " + name, 1, 2, "head-i")),
    headerCell("Static Check", 1, 2, "head-ii"), headerCell("Similarity Check", 1, 2, "head-ii"),
    headerCell("Execution Check", 3, 1, "head-ii"), headerCell("领域 Rubrics", domainCriteria.length, 1, "head-iii"),
    headerCell("Human Baseline", 1, 2, "head-iii"), headerCell("RUN_STATUS", 1, 2, "head-iii"),
    headerCell("是否需要加难", 1, 2, "head-iii"));
  const tertiary = append(el("tr"), ...["Sandbox Build", "Oracle", "NOP"].map(name => headerCell(name, 1, 1, "head-ii")),
    ...domainCriteria.map(([id, name]) => headerCell(id + " " + name, 1, 1, "head-iii")));
  return append(el("thead"), primary, secondary, tertiary);
}
function createGroup(team, found, totals, filtering) {
  const group = el("details", "group");
  group.open = expanded.has(team.name) || filtering || state.team !== "all";
  group.addEventListener("toggle", () => {
    if (filtering) return;
    if (group.open) expanded.add(team.name);
    else expanded.delete(team.name);
  });
  const identity = append(el("span"), el("strong", "", team.name), el("small", "", [team.institution, team.field, team.contact && `对接 ${team.contact}`].filter(Boolean).join(" · ")));
  const left = append(el("span", "summary-left"), el("span", "chevron"), el("span", "team-avatar", team.name === "Omar Yaghi" ? "OY" : team.name[0]), identity);
  const pieces = [[totals.retained, "入库"], [totals.revision, "返修"]];
  const right = append(el("span", "group-numbers"), ...pieces.map(([count, label]) => append(el("span"), el("b", "", count), document.createTextNode(" " + label))));
  const tasksInTeam = teamTasks.get(team.name);
  const stages = countByStage(tasksInTeam);
  const caption = stages.map((count, i) => count && `${["Ⅰ", "Ⅱ", "Ⅲ", "完成"][i]} ${count}`).filter(Boolean).join(" · ");
  const progress = tasksInTeam.length
    ? append(el("span", "group-progress"), progressBar(tasksInTeam), el("span", "progress-caption", caption))
    : append(el("span", "group-progress"), badge("pending", noTasksLabel));
  group.append(append(el("summary"), left, progress, right));
  if (!found.length) {
    group.append(el("p", "empty", "收到题包后将在这里显示准入进度。"));
    return group;
  }
  const sizes = [250, 122, 84, 148, 105, 155, ...Array(6).fill(97), ...Array(5).fill(105), ...Array(domainCriteria.length).fill(117), 115, 112, 107];
  const columns = append(el("colgroup"), ...sizes.map((size, index) => {
    const col = el("col", index ? "" : "task-name-col");
    if (index) col.style.width = size + "px";
    return col;
  }));
  const table = append(el("table"), columns, tableHeader(), append(el("tbody"), ...found.map(createRow)));
  table.style.setProperty("--table-fixed", sizes.slice(1).reduce((sum, size) => sum + size, 0) + "px");
  table.setAttribute("aria-label", `${team.name}任务进度`);
  const wrap = append(el("div", "table-wrap"), table);
  wrap.tabIndex = 0;
  wrap.setAttribute("aria-label", `${team.name}任务横向滚动表`);
  group.append(wrap);
  group.addEventListener("toggle", () => { if (group.open) jumpTable(wrap, visibleColumn); });
  return group;
}
function jumpTable(wrap, index) {
  if (!index) {
    wrap.scrollLeft = 0;
    return;
  }
  const row = wrap.querySelector("tbody tr");
  if (row) {
    const stickyWidth = getComputedStyle(row.cells[0]).position === "sticky" ? row.cells[0].offsetWidth : 0;
    wrap.scrollLeft = row.cells[index].offsetLeft - stickyWidth;
  }
}
function jumpColumns() {
  for (const table of byId("groups").querySelectorAll(".table-wrap")) jumpTable(table, visibleColumn);
  for (const button of byId("column-jumps").querySelectorAll("button[data-column]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.column) === visibleColumn));
  }
}
function render() {
  renderNavigation();
  renderCards();
  const selected = teams.find(team => team.name === state.team);
  byId("workspace-title").textContent = selected ? selected.name + " · 逐题明细" : "逐题明细";
  byId("team-context").textContent = selected
    ? [selected.institution, selected.field, selected.contact && `对接 ${selected.contact}`].filter(Boolean).join(" · ")
    : "点击进度条或检查列，查看对应关卡和证据。";
  const groups = byId("groups");
  groups.replaceChildren();
  const filtering = Boolean(state.query.trim() || state.taskState !== "all" || state.run !== "all");
  let count = 0;
  for (const team of selected ? [selected] : teams) {
    const group = teamTasks.get(team.name);
    const found = group.filter(matches);
    if (filtering && !found.length && (!selected || group.length)) continue;
    count += found.length;
    groups.append(createGroup(team, found, statsFor(group), filtering));
  }
  jumpColumns();
  byId("result-count").textContent = `显示 ${count} / ${selected ? teamTasks.get(selected.name).length : tasks.length} 道题 · 按三关顺序推进`;
  if (!groups.children.length) groups.append(el("p", "empty", "没有匹配的题目。可以调整筛选条件。"));
}

function checkRow(label, item, description = "", indent = false, binary = false) {
  const row = append(el("div", "check-row"), el("strong", indent ? "indent" : "", label),
    badge(item.status, binary ? (item.status === "pass" ? "√ 通过" : "× 未通过") : labels[item.status]),
    el("p", indent ? "indent" : "", item.detail));
  row.dataset.review = label;
  if (description) row.append(el("small", indent ? "indent" : "", description));
  return row;
}
function metaItem(label, value, wide = false) {
  return append(el("div", wide ? "wide" : ""), el("dt", "", label), el("dd", "", value));
}
function sectionI(task) {
  return packageCriteria.map(([id, label, desc]) => checkRow(id + " " + label, task.rubrics[id], desc, false, true));
}
function sectionII(task) {
  const nodes = [
    checkRow("Static Check · 静态检查", task.static),
    checkRow("Similarity Check · 相似性", task.similarity),
    el("h3", "checks-heading", "Execution Check · 执行验证"),
  ];
  for (const [id, label, detail] of [
    ["build", "Sandbox Build", "确认当前题包能构建隔离的求解与评审环境。"],
    ["oracle", "Oracle", "同版本的参考解须在隔离环境中得 1。"],
    ["nop", "NOP", "空代理在隔离环境中须得 0。"],
  ]) nodes.push(checkRow(label, task.execution[id], detail, true));
  return nodes;
}
function sectionIII(task) {
  const rows = [el("h3", "checks-heading", "领域 Rubrics")];
  for (const [id, title, desc] of domainCriteria) rows.push(checkRow(id + " " + title, task.domain[id] || unknown, desc, false, true));
  rows.push(el("h3", "checks-heading", "基线与运行"));
  rows.push(checkRow("Human Baseline", task.baseline));
  rows.push(checkRow("RUN_STATUS", runStatus(task)));
  if (task.runs.length) {
    rows.push(append(el("ul", "run-list"), ...task.runs.map(run => {
      const item = el("li", "", `GPT-6.2-${run.model} · ${run.timeout ? "超时" : run.exit === 0 ? "正常结束" : `退出码 ${run.exit}`} · 原判分 ${run.loggedScore} · 结果复判 ${run.resultReward ?? "未记录"} · ${(run.elapsed / 60).toFixed(1)} 分钟`);
      if (run.source) item.append(el("div", "record", run.source));
      return item;
    })));
  }
  rows.push(checkRow("是否需要加难", task.harder));
  return rows;
}
function openDetails(key, initialStage = 0, review) {
  const task = taskByKey.get(key);
  if (!task) return;
  byId("detail-title").textContent = task.title;
  byId("detail-kicker").textContent = `${task.team} · ${task.id}`;
  const metadata = append(el("dl", "metadata"),
    metaItem("题号", task.id + (task.assigned ? "（看板编号）" : "")),
    metaItem("所属领域", task.field), metaItem("所属团队", task.team),
    metaItem("获取日期", task.received?.replace("T", " ").slice(0, 19) || "未记录"),
    ...(task.imported ? [metaItem("历史 Portal 入库记录", task.imported)] : []),
    ...(task.receivedNote ? [metaItem("获取日期依据", task.receivedNote, true)] : []));
  const tabs = el("div", "tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "关卡详情");
  const panel = el("section"); panel.id = "stage-panel"; panel.setAttribute("role", "tabpanel");
  panel.tabIndex = 0;
  const views = [
    ["Ⅰ 题包校验", sectionI], ["Ⅱ 可运行性", sectionII], ["Ⅲ 领域评审", sectionIII],
  ];
  const tabButtons = views.map(([name], i) => {
    const tab = el("button", "", name);
    tab.id = `stage-tab-${i}`; tab.type = "button"; tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panel.id);
    return tab;
  });
  function activate(i, focus = false) {
    for (const [index, tab] of tabButtons.entries()) {
      tab.setAttribute("aria-selected", String(index === i));
      tab.tabIndex = index === i ? 0 : -1;
    }
    panel.setAttribute("aria-labelledby", tabButtons[i].id);
    panel.replaceChildren(...views[i][1](task));
    if (focus) tabButtons[i].focus();
  }
  tabButtons.forEach((tab, i) => {
    tab.onclick = () => activate(i);
    tab.onkeydown = event => {
      const dest = {"ArrowLeft": (i + 2) % 3, "ArrowRight": (i + 1) % 3, Home: 0, End: 2}[event.key];
      if (dest === undefined) return;
      event.preventDefault();
      activate(dest, true);
    };
  });
  tabs.append(...tabButtons);
  const evidence = el("div", "record");
  if (task.source) evidence.append(el("strong", "", "题包来源 "), el("code", "", task.source));
  if (task.portalId) evidence.append(el("div", "", `历史 Portal 记录 ${task.portalId}`));
  byId("detail-content").replaceChildren(metadata,
    ...(task.revision ? [el("p", "notice", "第一关返修中 · " + task.revisionReason)] : []),
    append(el("div", "detail-progress"), progressBar([task]),
      el("span", "progress-caption", task.revision ? "当前停在第一关" :
        taskPosition(task) === 3 ? "三关均已完成" : "当前工作位置 · " + stageLabels[taskPosition(task)])),
    tabs, panel, ...(evidence.hasChildNodes() ? [evidence] : []));
  activate(initialStage);
  byId("details").showModal();
  byId("details").scrollTop = 0;
  if (review) {
    const row = [...panel.querySelectorAll("[data-review]")].find(item => item.dataset.review.split(" · ")[0] === review || item.dataset.review === review);
    if (row) {
      row.classList.add("focused-review");
      row.scrollIntoView({block: "nearest"});
    }
  }
}

function addGuide() {
  const panel = byId("guide-content");
  panel.append(
    el("p", "", "任务量以当前专家对接目录为准。Rubrics 只显示 √ 或 ×，可点击打开逐项评审依据。"),
    el("p", "", "三关各占总进度的三分之一。前一关全部通过才累计下一关进度。已有运行证据照常显示在对应格内。团队进度为组内逐题进度的平均值。"),
    append(el("div", "key-line"), ...Object.keys(labels).map(status => badge(status))),
    el("h3", "section-heading", "Ⅰ Task Package Validation"),
    el("p", "", "第一关为自动化关卡。存在依据和检查通过分别记录。"),
    ...packageCriteria.map(([id, title, desc]) => append(el("div", "check-row"), el("strong", "", id + " " + title), el("p", "", desc))),
    el("h3", "section-heading", "Ⅱ Feasibility Check"),
    el("p", "", "静态检查看包结构和核验入口。相似性检查比较题集中的重叠。执行验证包含 Sandbox Build、Oracle 和 NOP。同题旧版记录保留为历史证据。"),
    el("h3", "section-heading", "Ⅲ Domain Review"),
    el("p", "", "领域评审聚焦科研价值、科学推理深度、捷径抵抗和难度。"),
    ...domainCriteria.map(([id, title, desc, mapping]) => append(el("div", "check-row"), el("strong", "", id + " " + title), el("p", "", desc), el("small", "", "对应 TBS · " + mapping))),
    el("h3", "section-heading", "证据来源"),
    el("p", "", "获取日期取当前题包目录或 ZIP 的文件系统创建时间。Execution 中的运行证据和 RUN_STATUS 来自 mmb-astra-sol-trajectories，Oracle 与 NOP 按对应记录认定。"),
  );
  const link = el("a", "", "TBS 官方 40 项 rubric");
  link.href = "https://github.com/harbor-framework/terminal-bench-science/blob/main/rubrics/task-implementation.toml";
  link.target = "_blank"; link.rel = "noopener noreferrer";
  panel.append(append(el("p", "record"), link));
}

const teamSelect = byId("team-select");
for (const [value, label] of [["all", "所有团队"], ...teams.map(t => [t.name, teamTasks.get(t.name).length ? t.name : `${t.name} · ${noTasksLabel}`])]) {
  const option = el("option", "", label); option.value = value; teamSelect.append(option);
}
teamSelect.onchange = event => selectTeam(event.target.value);
byId("query").oninput = event => { state.query = event.target.value; render(); };
byId("state").onchange = event => { state.taskState = event.target.value; render(); };
byId("run-filter").onchange = event => { state.run = event.target.value; render(); };
byId("clear").onclick = () => {
  Object.assign(state, {team: "all", taskState: "all", run: "all", query: ""});
  for (const team of teams) expanded.add(team.name);
  visibleColumn = initialColumn;
  syncFilters();
  render();
};
byId("column-jumps").onclick = event => {
  const button = event.target.closest("button[data-column]");
  if (!button) return;
  visibleColumn = Number(button.dataset.column);
  jumpColumns();
};
const date = byId("as-of"); date.dateTime = asOf; date.textContent = "数据截至 " + asOf;
for (const dialog of [byId("details"), byId("guide")]) {
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  };
}
byId("rubric-guide").onclick = () => byId("guide").showModal();
addGuide();
renderAstraTarget();
renderSummary();
render();
