"use strict";

const packageCriteria = [
  ["R1", "题意明确", "研究对象、条件、单位和核心交付物有明确含义。"],
  ["R2", "任务可执行", "题包随附或明确说明必要输入、工具及运行依赖，求解者可以在指定环境中按题面开展任务。沙盒构建和实跑结果在第二阶段验证。"],
  ["R3", "结果可核验", "参考答案、独立数据或可信原始记录能验证最终结果，并与题定对象和条件相符。"],
  ["R4", "题面与判分一致", "所有影响得分的科学要求均有公开说明，每项核心交付物都有对应检查。"],
  ["R5", "二元规则明确", "科学检查、数值容差、并列和等价答案有明确准则，全部通过得 1。"],
  ["R6", "自主探索空间", "研究方法、证据选择或实验方案中至少有一项实质性的自主决策。"],
];

const labels = {
  pass: "已通过",
  fail: "未通过",
  pending: "待核验",
  observed: "有部分证据",
  historical: "历史记录",
  review: "需复核",
};
const pendingScience = {status: "pending", detail: "待指导老师提交科学意义、重要性和科学难点说明，并确认结论。"};
const pendingReference = {status: "pending", detail: "待出题学生登记当前版本参考解及求解证据。"};
const pendingDifficulty = {status: "pending", detail: "待结合 reference solution 和 baseline agent 轨迹复核当前版本。"};
const noTasksLabel = "尚未提供题目";
const {tasks, teams, asOf, categories, evidenceCategories, templateLibrary} = window.MMB_ADMISSION;
const taskByKey = new Map(tasks.map(task => [task.key, task]));
const teamTasks = new Map(teams.map(team => [
  team.name, tasks.filter(task => task.team === team.name)
    .sort((a, b) => a.revision - b.revision || a.id.localeCompare(b.id, "en", {numeric: true})),
]));
const categoryById = new Map(categories.map(category => [category.id, category]));
const evidenceById = new Map(evidenceCategories.map(category => [category.id, category]));
const templateById = new Map(templateLibrary.cards.map(card => [card.id, card]));
const categoryName = task => categoryById.get(task.categoryId)?.name ?? "待归类";
const evidenceName = task => evidenceById.get(task.evidenceId)?.name ?? "待归类";
const evidenceTag = task => task.evidenceId ? `${task.evidenceId} · ${task.modeContract?.evidenceSource ?? evidenceName(task)}` : "取证方式待归类";
const state = {team: "all", taskState: "all", run: "all", category: "all", evidence: "all", iteration: "all", query: ""};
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
  return {total: group.length, revision, retained: group.length - revision, run: group.filter(hasRunRecord).length};
}
const scoredRun = run => [0, 1].includes(run.resultReward);
const hasRunRecord = task => task.runs.length > 0 || task.iterations?.some(round => round.runs.length > 0);
const hasFullScore = task => task.runs.some(run => run.resultReward === 1);
const regradedTaskCount = tasks.filter(task => task.runs.some(scoredRun)).length;
const fullScoreTaskCount = tasks.filter(hasFullScore).length;
const modelFullScoreSummary = `Astra 或 Sol 满分 ${fullScoreTaskCount} / ${regradedTaskCount} 道`;
const stageLabels = ["Ⅰ 任务包核验", "Ⅱ 可行性检查", "Ⅲ 科学价值", "Ⅳ Agent 难度"];
const stageOutcomes = [...stageLabels, "Ⅲ + Ⅳ 并行待审", "四阶段通过"];
const stageCodes = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅲ+Ⅳ", "通过"];
const science = task => task.review?.science ?? pendingScience;
const lastRound = task => task.iterations?.at(-1);
const currentRound = task => {
  const round = lastRound(task);
  return round?.version && round.version === task.packageVersion ? round : undefined;
};
const reference = task => currentRound(task)?.reference ?? task.referenceCandidate ?? pendingReference;
const currentRuns = task => currentRound(task)?.runs ?? [];
const validRun = run => run.exit === 0 && !run.timeout && scoredRun(run);
function roundDifficulty(round) {
  const hasValidRun = round.runs.some(validRun);
  const decision = round.difficulty ?? (hasValidRun
    ? {status: "review", detail: "已登记有效实测结果，待用 Agent trajectory 和参考解给出难度结论。"}
    : pendingDifficulty);
  if (decision.status === "pass" && (round.running || !hasValidRun || round.reference?.status !== "pass")) {
    return {status: "review", detail: "已登记通过结论，待完成本轮运行并补齐同版参考解与有效复判。"};
  }
  return decision;
}
function difficulty(task) {
  const round = currentRound(task);
  return round ? roundDifficulty(round) : pendingDifficulty;
}
const workflowSteps = [
  ["step-1", "模板归类", "项目组制定模板，把每道题分入对应模板。"],
  ["step-2", "联系专家团队，将题目与对应类别的模板对齐", "确认模板、题目需调整的内容和对接人。"],
  ["step-3", "环境与参考解", "为专家提供包含智能体同等数据和工具的环境，并收取同版 reference solution。"],
  ["step-4", "运行与加难", "在 RUN_STATUS 查看 /run 结果与 Agent trajectory，结合参考解判断是否需要加难，并登记轮次。"],
];
const environmentLabel = "为专家提供包含智能体同等数据和工具的环境";
const difficultyLabel = "是否需要加难 / 第 X 轮加难";
const workflowChecks = task => [
  task.review?.template ?? (task.templateId
    ? {status: "observed", detail: `已映射 ${task.templateId}（${categoryName(task)}，${evidenceTag(task)}）。待核对本题与模板的适配情况。`}
    : {status: "pending", detail: task.modeContract?.reviewNote ?? "待核对当前题包版本并分配任务模板。"}),
  task.review?.teamAlignment ?? {status: "pending", detail: "待登记与专家团队的会议结论和题包调整事项。"},
  task.review?.environment ?? {status: "pending", detail: "待登记环境入口，并确认专家可访问与智能体同等的数据和工具。"},
];
function difficultyCaption(assessment, round) {
  const verdict = {pass: "无需再加难", fail: "需要加难"}[assessment.status] ?? "待评审";
  if (!round?.hardeningRound) return verdict;
  return `第 ${round.hardeningRound} 轮加难 · ${round.version ? verdict : "修改中"}`;
}
const hardeningInProgress = task => lastRound(task)?.version ? currentRound(task) : lastRound(task);
function completedSteps(task) {
  const [template, alignment, environment] = workflowChecks(task);
  return [
    template.status === "pass",
    alignment.status === "pass",
    environment.status === "pass" && reference(task).status === "pass",
    difficulty(task).status === "pass",
  ];
}
const agentChecks = task => [reference(task), difficulty(task)];
const needsAgentReview = task => agentChecks(task).some(check => check.status !== "pass");
const stageChecks = [
  task => packageCriteria.map(([id]) => task.rubrics[id]),
  task => [task.static, task.similarity, ...Object.values(task.execution)],
  task => [science(task)],
  agentChecks,
];
function runStatus(task) {
  const round = currentRound(task);
  const runs = currentRuns(task);
  const valid = runs.filter(validRun).length;
  if (round?.running) return {status: "observed", caption: "运行中", detail: `本轮运行中，已登记 ${runs.length} 次结果。`};
  if (runs.length) return {
    status: valid ? "pass" : "review",
    caption: valid ? `有效 ${valid}/${runs.length}` : "待有效结果",
    detail: `本轮 ${runs.length} 次运行，${valid} 次正常结束且已有二元复判。`,
  };
  if (lastRound(task)?.version && !round) {
    return {status: "pending", caption: "待新版运行", detail: "当前题包已变更，待登记新版本的 /run 结果。"};
  }
  return {status: "pending", caption: "未运行", detail: "本轮暂无绑定当前题包版本的 /run 结果。"};
}
function taskProgress(task) {
  const [packageDone, feasibility, scientific, agent] = stageChecks.map(checks => {
    const items = checks(task);
    return items.filter(item => item.status === "pass").length / items.length;
  });
  if (packageDone < 1 || task.revision) return {position: 0, value: Math.min(packageDone * 25, 24)};
  if (feasibility < 1) return {position: 1, value: 25 * (1 + feasibility)};
  const position = scientific < 1 ? (agent < 1 ? 4 : 2) : (agent < 1 ? 3 : 5);
  return {position, value: 25 * (2 + scientific + agent)};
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
  rail.append(fill, el("i", "progress-milestone first"), el("i", "progress-milestone second"), el("i", "progress-milestone third"));
  const bar = append(el("span", "progress-block"), rail, el("span", "progress-value", `${percent}%`));
  bar.title = `准入进度 ${percent}%。前两阶段顺序核验，后两阶段并行计入。`;
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", bar.title);
  return bar;
}
function progressCell(task) {
  const position = taskPosition(task);
  const label = task.revision ? "Ⅰ 返修中" : stageOutcomes[position];
  const button = append(el("button", "progress-button"), progressBar([task]), el("span", "progress-caption", label));
  button.type = "button";
  button.title = `${label}。点击查看检查记录。`;
  button.setAttribute("aria-label", `${task.id} ${label}，查看进度`);
  button.onclick = () => openDetails(task.key, position === 4 ? 2 : Math.min(position, 3));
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
function openTaskList({team = "all", taskState = "all", run = "all", category = "all", evidence = "all", iteration = "all", column = initialColumn} = {}) {
  Object.assign(state, {team, taskState, run, category, evidence, iteration, query: ""});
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
    const active = state.team === "all" && !state.query && state.iteration === "all" &&
      state.taskState === (filter.taskState ?? "all") && state.run === (filter.run ?? "all");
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
  const scored = tasks.filter(task => task.runs.some(run => run.model === "Astra" && scoredRun(run)));
  const passed = scored.filter(task => task.runs.some(run => run.model === "Astra" && run.resultReward === 1)).length;
  const rate = scored.length ? passed * 100 / scored.length : null;
  const actual = rate === null ? "暂无结果" : `${rate.toFixed(1)}%`;
  const status = rate === null ? "暂无数据" : rate < target ? "已达目标" : "未达目标";
  const tone = rate === null ? "pending" : rate < target ? "pass" : "review";
  byId("astra-metric").append(el("strong", "", actual), badge(tone, status));
  byId("astra-count").textContent = scored.length ? `仅 Astra：${passed} / ${scored.length} 道满分` : "等待 Astra 二元复判结果";
  byId("model-full-score-count").textContent = regradedTaskCount
    ? `${modelFullScoreSummary} · 最新二元复判，按题去重`
    : "等待模型二元复判结果";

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
function renderIterationSummary() {
  const completion = tasks.map(completedSteps);
  const filter = byId("iteration-filter");
  const columns = [18, 19, 20, 22];
  for (const [index, [key, title, description]] of workflowSteps.entries()) {
    const label = `Step ${index + 1} · ${title}`;
    const waiting = completion.filter(steps => !steps[index]).length;
    filter.add(new Option(`${label}待完成`, key));
    const button = append(el("button", "workflow-step"),
      el("strong", "", label), el("span", "summary-note", description), el("b", "", `${waiting} 道待完成`));
    button.type = "button";
    button.onclick = () => openTaskList({iteration: key, column: columns[index]});
    byId("workflow-steps").append(button);
  }
  filter.add(new Option("四步已完成", "workflow-done"));
  byId("workflow-completed").textContent = `四步已完成 ${completion.filter(steps => steps.every(Boolean)).length} 道。`;
}
function renderSummary() {
  const stageCounts = countByStage(tasks);
  const submissions = teams.filter(team => teamTasks.get(team.name).length);
  const waiting = tasks.filter(task => taskPosition(task) === 1 && [task.execution.oracle, task.execution.nop].some(check => check.status === "pending")).length;
  byId("executive-intro").textContent = `已收到 ${submissions.length} / ${teams.length} 个团队的题包。题包与可行性依次核验，科学价值与 Agent 难度并行评审。`;
  const legend = append(el("ul", "stage-legend"), ...stageOutcomes.map((label, index) => {
    const marker = el("span", `stage-swatch stage-tone-${index}`);
    marker.setAttribute("aria-hidden", "true");
    return append(el("li"), marker, el("span", "", label), el("strong", "", stageCounts[index]));
  }));
  byId("stage-chart").append(stageMeter(stageCounts, Math.max(tasks.length, 1)), legend);
  const priorities = byId("priorities");
  const waitingScience = tasks.filter(task => science(task).status !== "pass").length;
  const waitingAgent = tasks.filter(needsAgentReview).length;
  if (waiting) priorities.append(priorityItem(`第二关有 ${waiting} 道题待补 Oracle 或 NOP 执行记录。`, "查看第二关", {taskState: "feasibility", column: 12}));
  if (waitingScience) priorities.append(priorityItem(`${waitingScience} 道题待指导老师完成科学价值评审。`, "查看科学价值", {taskState: "science-pending", column: 17}));
  if (waitingAgent) priorities.append(priorityItem(`${waitingAgent} 道题待补参考解、运行证据或加难结论。`, "查看 Agent 难度", {taskState: "agent-pending", column: 18}));
  if (fullScoreTaskCount) priorities.append(priorityItem(`历史基线中 ${modelFullScoreSummary}。`, "查看历史满分题", {taskState: "model-full-score", run: "recorded", column: 18}));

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
function templateLink(id, label = id) {
  const link = el("a", "category-report", label);
  link.href = `expert-templates.html#${id}`;
  link.title = id;
  return link;
}

function renderTemplateMatrix() {
  const counts = new Map();
  for (const task of tasks) {
    if (task.templateId) counts.set(task.templateId, (counts.get(task.templateId) ?? 0) + 1);
  }
  const head = append(el("thead"), append(el("tr"), headerCell("信息获取方式"),
    ...categories.map(goal => headerCell(goal.name)), headerCell("合计")));
  const body = append(el("tbody"), ...evidenceCategories.map(evidence => {
    const label = el("th", "", `${evidence.id} · ${evidence.name}`);
    label.scope = "row";
    let total = 0;
    const cells = categories.map(goal => {
      const id = `MMB-${evidence.id}-${String(goal.id).padStart(2, "0")}`;
      const count = counts.get(id) ?? 0;
      total += count;
      if (!count) return el("td", "empty-combination", "未覆盖");
      if (!templateById.has(id)) return el("td", "", `${count} 道 · 待选样`);
      return append(el("td"), templateLink(id, `${count} 道`));
    });
    return append(el("tr"), label, ...cells, el("td", "", total));
  }));
  const total = el("th", "", "合计");
  total.scope = "row";
  body.append(append(el("tr"), total,
    ...categories.map(goal => el("td", "", tasks.filter(task => task.categoryId === goal.id).length)),
    el("td", "", tasks.filter(task => task.templateId).length)));
  byId("template-matrix").replaceChildren(head, body);
  const combinations = categories.length * evidenceCategories.length;
  byId("template-coverage").textContent =
    `${counts.size}／${combinations} 个组合已有题，${combinations - counts.size} 个未覆盖。点击有模板卡的格子查看实题。`;
}

function renderCategories() {
  renderTemplateMatrix();
  const evidenceCards = byId("evidence-cards");
  const evidenceFilter = byId("evidence-filter");
  for (const category of evidenceCategories) {
    const count = tasks.filter(task => task.evidenceId === category.id).length;
    const title = `${category.id} · ${category.name}`;
    evidenceFilter.add(new Option(title, category.id));
    const button = el("button", "category-view", `查看 ${count} 道题`);
    button.type = "button";
    button.setAttribute("aria-label", `查看${title}的 ${count} 道题`);
    button.onclick = () => openTaskList({evidence: category.id, column: 0});
    evidenceCards.append(append(el("article", "category-card"), el("h4", "", title),
      el("p", "category-explanation", category.definition),
      append(el("div", "category-actions"), button)));
  }
  const cards = byId("category-cards");
  const filter = byId("category-filter");
  for (const category of categories) {
    const group = tasks.filter(task => task.categoryId === category.id);
    const teamCount = new Set(group.map(task => task.team)).size;
    filter.add(new Option(category.name, category.id));
    const reportLink = el("a", "category-report", "查看归类依据");
    reportLink.href = `classification-report.html#category-${category.id}`;
    reportLink.setAttribute("aria-label", `查看${category.name}的归类依据`);
    const viewButton = el("button", "category-view", `查看 ${group.length} 道题`);
    viewButton.type = "button";
    viewButton.setAttribute("aria-label", `查看${category.name}的 ${group.length} 道题`);
    viewButton.onclick = () => openTaskList({category: String(category.id), column: 0});
    cards.append(append(el("article", "category-card"),
      el("h4", "", category.name),
      el("p", "category-count", `${group.length} 道 · ${teamCount} 个团队`),
      el("p", "category-explanation", category.formal),
      append(el("div", "category-actions"), reportLink, viewButton)));
  }
  const pending = tasks.filter(task => task.categoryId === null).length;
  if (pending) {
    filter.add(new Option("待归类", "unclassified"));
    evidenceFilter.add(new Option("待归类", "unclassified"));
  }
  byId("taxonomy-coverage").textContent =
    `${tasks.length - pending} 道已归类 · ${evidenceCategories.length} 种取证方式 · ${categories.length} 类科学目标${pending ? ` · ${pending} 道待归类` : ""}`;
}

function syncFilters() {
  byId("category-filter").value = state.category;
  byId("evidence-filter").value = state.evidence;
  byId("state").value = state.taskState;
  byId("run-filter").value = state.run;
  byId("iteration-filter").value = state.iteration;
  byId("query").value = state.query;
}
function matches(task) {
  if (state.iteration !== "all") {
    const completion = completedSteps(task);
    const index = workflowSteps.findIndex(([key]) => key === state.iteration);
    if (state.iteration === "workflow-done" ? !completion.every(Boolean) : completion[index]) return false;
  }
  if (state.category !== "all" && (String(task.categoryId ?? "unclassified") !== state.category)) return false;
  if (state.evidence !== "all" && (task.evidenceId ?? "unclassified") !== state.evidence) return false;
  const query = state.query.trim().toLocaleLowerCase();
  if (query && ![task.id, task.title, task.field, task.team, categoryName(task), evidenceName(task), evidenceTag(task), task.templateId ?? "", task.legacyCategory ?? "", task.inputSource ?? "", task.source ?? ""].some(s => s.toLocaleLowerCase().includes(query))) return false;
  if (state.taskState === "revision" && !task.revision) return false;
  if (state.taskState === "retained" && task.revision) return false;
  if (state.taskState === "feasibility" && taskPosition(task) !== 1) return false;
  if (state.taskState === "science-pending" && science(task).status === "pass") return false;
  if (state.taskState === "agent-pending" && !needsAgentReview(task)) return false;
  if (state.taskState === "admitted" && taskPosition(task) !== 5) return false;
  if (state.taskState === "difficulty" && difficulty(task).status !== "fail") return false;
  if (state.taskState === "model-full-score" && !hasFullScore(task)) return false;
  if (state.run === "recorded" && !hasRunRecord(task)) return false;
  if (state.run === "unrecorded" && hasRunRecord(task)) return false;
  if (state.run === "current" && !currentRuns(task).length) return false;
  return true;
}
function statusCell(task, stage, label, item, short = item.caption ?? labels[item.status], binary = false) {
  if (binary) short = {pass: "√", fail: "×"}[item.status] ?? short;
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
  const tags = append(el("div", "task-tags"), el("span", "category-tag", categoryName(task)),
    el("span", "evidence-tag", evidenceTag(task)));
  if (templateById.has(task.templateId)) tags.append(templateLink(task.templateId));
  else if (task.templateId) tags.append(el("span", "evidence-tag", task.templateId));
  append(row, append(el("td", "sticky-task"), title, tags),
    el("td", "task-code-cell", task.id), el("td", "", task.team), el("td", "", task.field), received,
    append(el("td", "progress-cell"), progressCell(task)));
  for (const [id, name] of packageCriteria) row.append(statusCell(task, 0, id + " " + name, task.rubrics[id], undefined, true));
  for (const [name, item] of [["Static Check", task.static], ["Similarity Check", task.similarity],
    ["Sandbox Build", task.execution.build], ["Oracle", task.execution.oracle], ["NOP", task.execution.nop]]) {
    row.append(statusCell(task, 1, name, item, item.status === "pending" ? "未执行" :
      name === "Sandbox Build" && item.status === "pass" ? "已运行" : labels[item.status]));
  }
  const assessment = difficulty(task);
  const [template, alignment, environment] = workflowChecks(task);
  row.append(
    statusCell(task, 2, "导师科学价值评审", science(task)),
    statusCell(task, 3, "模板归类", template),
    statusCell(task, 3, workflowSteps[1][1], alignment),
    statusCell(task, 3, environmentLabel, environment),
    statusCell(task, 3, "Reference solution", reference(task)),
    statusCell(task, 3, "RUN_STATUS", runStatus(task)),
    statusCell(task, 3, difficultyLabel, assessment, difficultyCaption(assessment, hardeningInProgress(task))),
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
    headerCell("准入进度", 1, 3), headerCell("Ⅰ 任务包核验", packageCriteria.length, 1, "head-i"),
    headerCell("Ⅱ Feasibility Check", 5, 1, "head-ii"), headerCell("Ⅲ 科学价值评估", 1, 1, "head-iii"),
    headerCell("Ⅳ Agent 难度评估", 6, 1, "head-iv"));
  const secondary = append(el("tr"),
    ...["题目名", "编号", "团队", "领域", "获取日期"].map((name, i) => headerCell(name, 1, 2, i ? "" : "sticky-task")),
    ...packageCriteria.map(([id, name]) => headerCell(id + " " + name, 1, 2, "head-i")),
    headerCell("Static Check", 1, 2, "head-ii"), headerCell("Similarity Check", 1, 2, "head-ii"),
    headerCell("Execution Check", 3, 1, "head-ii"), headerCell("导师科学价值评审", 1, 2, "head-iii"),
    headerCell("Step 1 · 模板归类", 1, 2, "head-iv"),
    headerCell(`Step 2 · ${workflowSteps[1][1]}`, 1, 2, "head-iv"),
    headerCell("Step 3 · 环境与参考解", 2, 1, "head-iv"),
    headerCell("Step 4 · 运行与加难", 2, 1, "head-iv"));
  const tertiary = append(el("tr"), ...["Sandbox Build", "Oracle", "NOP"].map(name => headerCell(name, 1, 1, "head-ii")),
    ...[environmentLabel, "Reference solution", "RUN_STATUS", difficultyLabel].map(name => headerCell(name, 1, 1, "head-iv")));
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
  const caption = stages.map((count, i) => count && `${stageCodes[i]} ${count}`).filter(Boolean).join(" · ");
  const progress = tasksInTeam.length
    ? append(el("span", "group-progress"), progressBar(tasksInTeam), el("span", "progress-caption", caption))
    : append(el("span", "group-progress"), badge("pending", noTasksLabel));
  group.append(append(el("summary"), left, progress, right));
  if (!found.length) {
    group.append(el("p", "empty", "收到题包后将在这里显示准入进度。"));
    return group;
  }
  const sizes = [250, 122, 84, 148, 105, 155, ...Array(packageCriteria.length).fill(97), ...Array(5).fill(105), 145, 142, 232, 208, 135, 112, 205];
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
  const filtering = Boolean(state.query.trim() || state.taskState !== "all" || state.run !== "all" || state.category !== "all" || state.evidence !== "all" || state.iteration !== "all");
  let count = 0;
  for (const team of selected ? [selected] : teams) {
    const group = teamTasks.get(team.name);
    const found = group.filter(matches);
    if (filtering && !found.length && (!selected || group.length)) continue;
    count += found.length;
    groups.append(createGroup(team, found, statsFor(group), filtering));
  }
  jumpColumns();
  byId("result-count").textContent = `显示 ${count} / ${selected ? teamTasks.get(selected.name).length : tasks.length} 道题`;
  if (!groups.children.length) groups.append(el("p", "empty", "没有匹配的题目。可以调整筛选条件。"));
}

function checkRow(label, item, description = "", indent = false, binary = false) {
  const row = append(el("div", "check-row"), el("strong", indent ? "indent" : "", label),
    badge(item.status, (binary ? {pass: "√ 通过", fail: "× 未通过"}[item.status] : undefined) ?? item.caption ?? labels[item.status]),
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
  return [checkRow("导师科学价值评审", science(task), "由指导老师说明研究意义、重要性和科学难点。")];
}
function runList(runs, historical = false) {
  return append(el("ul", "run-list"), ...runs.map(run => {
    const model = historical ? `GPT-6.2-${run.model}` : run.model;
    const ended = run.timeout ? "超时" : run.exit === 0 ? "正常结束" : `退出码 ${run.exit}`;
    const score = `二元复判 ${run.resultReward ?? "未记录"}`;
    const context = historical ? ` · 原判分 ${run.loggedScore} · ${(run.elapsed / 60).toFixed(1)} 分钟` : "";
    const item = el("li", "", `${model} · ${ended} · ${score}${context}`);
    if (run.source) item.append(el("div", "record", historical ? run.source : `/run 证据 · ${run.source}`));
    if (run.trajectory) item.append(el("div", "record", `Agent trajectory · ${run.trajectory}`));
    return item;
  }));
}
function roundEntry(round, index, rounds, packageVersion) {
  const assessment = roundDifficulty(round);
  const headline = append(el("summary"), el("strong", "", `第 ${index + 1} 次迭代记录`), el("span", "", round.updated),
    badge(assessment.status, difficultyCaption(assessment, round)));
  const card = append(el("details", "round-entry"), headline);
  card.open = index === rounds.length - 1;
  card.append(append(el("dl", "metadata"),
    metaItem("题包版本", round.version ?
      `${round.version}${round.version === packageVersion ? " · 当前题包" : " · 历史题包"}` : "待提交", true),
    metaItem("负责人", round.owner ?? "未登记"),
    metaItem("改动依据", round.diagnosis ?? "未登记"),
    metaItem("本轮改动", round.change, true),
    metaItem("下一步", round.nextAction ?? "未登记", true)));
  card.append(checkRow("参考解", round.reference ?? pendingReference));
  if (round.difficulty?.detail && round.difficulty.detail !== assessment.detail) {
    card.append(checkRow("登记的复核意见", {status: "historical", detail: round.difficulty.detail}));
  }
  card.append(checkRow("本轮加难结论", assessment));
  return card;
}
function runEvidence(task, rounds) {
  const current = currentRound(task);
  const records = [];
  for (const [index, round] of rounds.entries()) {
    if (!round.runs.length) continue;
    const caption = round === current ? "本轮" : "历史记录";
    const entry = append(el("details", "round-entry"),
      el("summary", "", `第 ${index + 1} 次迭代记录 · ${caption} · ${round.runs.length} 次运行`),
      runList(round.runs));
    entry.open = round === current;
    records.unshift(entry);
  }
  if (task.runs.length) {
    records.push(append(el("details", "round-entry"),
      el("summary", "", `未绑定版本的历史基线 · ${task.runs.length} 次`), runList(task.runs, true)));
  }
  return records;
}
function sectionIV(task) {
  const rounds = task.iterations ?? [];
  const [template, alignment, environment] = workflowChecks(task);
  const rows = [
    el("h3", "checks-heading step-heading", "Step 1"),
    checkRow("模板归类", template, workflowSteps[0][2]),
    el("h3", "checks-heading step-heading", "Step 2"),
    checkRow(workflowSteps[1][1], alignment, workflowSteps[1][2]),
    el("h3", "checks-heading step-heading", "Step 3 · 环境与参考解"),
    checkRow(environmentLabel, environment, "记录环境入口以及数据和工具的一致性核对结果。"),
    append(el("p", "record"), el("strong", "", "当前题包版本 "), el("code", "", task.packageVersion ?? "待刷新数据")),
    checkRow("Reference solution", reference(task), "由出题专家或团队指定的出题学生在该环境中完成，并登记同版本的核验依据。"),
    el("h3", "checks-heading step-heading", "Step 4 · 运行与加难"),
    checkRow("RUN_STATUS", runStatus(task), "查看 /run 结果、Agent trajectory 和各轮运行记录。"),
    ...runEvidence(task, rounds),
  ];
  const assessment = difficulty(task);
  rows.push(checkRow(difficultyLabel, {...assessment, caption: difficultyCaption(assessment, hardeningInProgress(task))},
    "对照 RUN_STATUS 中的运行证据与同版参考解，记录评审结论及加难改动。"));
  const history = rounds.map((round, index) => roundEntry(round, index, rounds, task.packageVersion)).reverse();
  const help = el("a", "", "逐轮登记说明");
  help.href = "README.md";
  help.target = "_blank";
  rows.push(append(el("div", "round-heading"), el("h3", "checks-heading", "逐轮记录"), help),
    ...(history.length ? history : [el("p", "summary-note", "待根据运行轨迹和参考解登记本轮评审结论。")]));
  const legacyChecks = [["历史难度初评", task.harder], ["历史参考解登记", task.review?.reference],
    ["历史加难判断", task.review?.difficulty]].filter(([, record]) => record?.detail);
  if (legacyChecks.length) {
    const historical = append(el("details", "round-entry"), el("summary", "", "历史评审备注"));
    historical.append(...legacyChecks.map(([label, record]) => checkRow(label, {status: "historical", detail: record.detail})));
    rows.push(historical);
  }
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
    metaItem("最终科学目标", categoryName(task)), metaItem("信息来源与获取方式", evidenceTag(task)),
    metaItem("Template ID", templateById.has(task.templateId) ? templateLink(task.templateId) : task.templateId ?? "待映射"),
    metaItem("输入证据", task.inputSource ?? "待核验"),
    ...(task.modeContract?.goalNote ? [metaItem("归类说明", task.modeContract.goalNote, true)] : []),
    ...(task.legacyCategory ? [metaItem("原科学分类", task.legacyCategory)] : []),
    ...(task.modeContract?.reviewNote ? [metaItem("模板复核", task.modeContract.reviewNote, true)] : []),
    metaItem("获取日期", task.received?.replace("T", " ").slice(0, 19) || "未记录"),
    ...(task.imported ? [metaItem("历史 Portal 入库记录", task.imported)] : []),
    ...(task.receivedNote ? [metaItem("获取日期依据", task.receivedNote, true)] : []));
  const tabs = el("div", "tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "关卡详情");
  const panel = el("section"); panel.id = "stage-panel"; panel.setAttribute("role", "tabpanel");
  panel.tabIndex = 0;
  const views = [sectionI, sectionII, sectionIII, sectionIV].map((section, i) => [stageLabels[i], section]);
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
      const dest = {"ArrowLeft": (i + views.length - 1) % views.length, "ArrowRight": (i + 1) % views.length, Home: 0, End: views.length - 1}[event.key];
      if (dest === undefined) return;
      event.preventDefault();
      activate(dest, true);
    };
  });
  tabs.append(...tabButtons);
  const evidence = el("div", "record");
  if (task.source) evidence.append(el("strong", "", "题包来源 "), el("code", "", task.source));
  if (task.portalId) evidence.append(el("div", "", `历史 Portal 记录 ${task.portalId}`));
  const contract = el("details", "round-entry");
  if (task.modeContract) {
    const axes = [["D", "初始输入"], ["X", "问题空间"], ["A", "动作及反馈"],
      ["J", "求解目标"], ["C", "约束条件"], ["V", "独立验证"]];
    contract.append(el("summary", "", "六元组与归类依据"),
      append(el("dl", "metadata"), ...axes.map(([id, name]) => metaItem(`${id} ${name}`, task.modeContract[id], true))));
  }
  byId("detail-content").replaceChildren(metadata,
    ...(task.revision ? [el("p", "notice", "第一关返修中 · " + task.revisionReason)] : []),
    append(el("div", "detail-progress"), progressBar([task]),
      el("span", "progress-caption", task.revision ? "当前停在第一关" : stageOutcomes[taskPosition(task)])),
    tabs, panel, ...(contract.hasChildNodes() ? [contract] : []), ...(evidence.hasChildNodes() ? [evidence] : []));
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
    el("p", "", "任务量以当前专家对接目录为准。点开任一检查格可查看依据。"),
    el("p", "", "四阶段各占 25%。Ⅰ、Ⅱ依次计入。两关通过后，Ⅲ、Ⅳ并行计入，任一评审无需等待另一项通过。四个阶段均通过后显示正式准入。团队进度为逐题平均。"),
    append(el("div", "key-line"), ...Object.keys(labels).map(status => badge(status))),
    el("h3", "section-heading", "Ⅰ Task Package Validation"),
    ...packageCriteria.map(([id, title, desc]) => append(el("div", "check-row"), el("strong", "", id + " " + title), el("p", "", desc))),
    el("h3", "section-heading", "Ⅱ Feasibility Check"),
    el("p", "", "静态检查看包结构和核验入口。相似性检查比较题集中的重叠。执行验证包含 Sandbox Build、Oracle 和 NOP。同题旧版记录保留为历史证据。"),
    el("h3", "section-heading", "Ⅲ 科学价值评估"),
    el("p", "", "项目组确认题目后，由徐丰力联系指导老师撰写科学意义、重要性和科学难点说明。Agent 难度由第四阶段评估。"),
    el("h3", "section-heading", "Ⅳ Agent 难度评估"),
    ...workflowSteps.map(([, title, description], index) => el("p", "", `Step ${index + 1} · ${title}。 ${description}`)),
    el("p", "", "四步都有独立的执行记录。题包更新后保留旧记录，按当前版本登记参考解、RUN_STATUS 和加难结论。重新运行同一版本时沿用已登记的加难轮次。"),
    el("h3", "section-heading", "证据来源"),
    el("p", "", "获取日期取当前题包目录或 ZIP 的文件系统创建时间。历史基线读取 mmb-astra-sol-trajectories，本轮 RUN_STATUS 读取逐轮登记。Oracle 与 NOP 按各自的执行记录认定。"),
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
byId("category-filter").onchange = event => { state.category = event.target.value; render(); };
byId("evidence-filter").onchange = event => { state.evidence = event.target.value; render(); };
byId("run-filter").onchange = event => { state.run = event.target.value; render(); };
byId("iteration-filter").onchange = event => { state.iteration = event.target.value; render(); };
byId("clear").onclick = () => {
  Object.assign(state, {team: "all", taskState: "all", run: "all", category: "all", evidence: "all", iteration: "all", query: ""});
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
renderIterationSummary();
renderAstraTarget();
renderSummary();
renderCategories();
render();
