const app = document.querySelector("#app");
const nav = document.querySelector(".nav-links");
const navToggle = document.querySelector(".nav-toggle");
const routes = new Set(["home", "honor", "rating", "performance", "elo", "training", "resources", "contests", "photos", "admin", "pending"]);
const schoolGroups = ["大连理工大学", "大连理工大学城市学院", "大连理工大学盘锦校区"];
const state = {
  data: null,
  honorYear: "all",
  honorMedal: "all",
  honorQuery: "",
  honorSchool: "all",
  pendingQuery: "",
  pendingSchool: "all",
  pendingId: null,
  guestPendingId: null,
  guestMessage: '',
  guestError: false,
  guestAccountOpen: false,
  guestAccountDraft: {},
  guestAccountMessage: '',
  guestAccountError: false,
  memberQuery: "",
  memberStatus: "all",
  memberYearFrom: "",
  memberYearTo: "",
  memberSchool: "all",
  memberSort: "recent",
  medalChartMode: "grouped",
  adminTraining: null,
  adminTrainingEdit: null,
  resources: null,
  resourcesLoading: false,
  resourcesError: "",
  resourceQuery: "",
  resourceType: "all",
  resourceCategory: "all",
  resourceDifficulty: "all",
  resourceTag: "all",
  adminSession: null,
  adminView: "members",
  adminMessage: "",
  adminError: false,
  adminAccountMember: 'all',
  adminAccountEdit: null,
  adminAccountDelete: null,
  adminRosterId: null,
  adminRosterQuery: '',
  adminRosterSchool: 'all',
  adminReviews: null,
  adminReviewStatus: 'pending',
  adminReviewKind: 'roster',
  adminReviewSchool: 'all',
  adminReviewPage: 1,
  adminReviewRequest: 0,
  adminReviewsLoading: false,
  adminCpcClaims: null,
  adminCpcStatus: 'pending',
  adminCpcDecision: null,
  adminCpcLoading: false,
  adminCpcRequest: 0,
  adminDiffs: null,
  adminDiffStatus: 'pending',
  adminDiffPage: 1,
  adminDiffRequest: 0,
  adminDiffLoading: false,
  adminDiffDecision: null,
  adminResources: null,
  adminResourceEdit: null,
  adminResourceDelete: null,
  adminResourceKind: 'pdf',
};

const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

const routeFromPath = () => {
  const route = location.pathname.split("/").filter(Boolean)[0] || "home";
  return routes.has(route) ? route : "home";
};

const medalClass = (medal) => ({ 金牌: "gold", 银牌: "silver", 铜牌: "bronze", 铁牌: "iron" }[medal] || "");
const resultMedal = (honor) => honor.medalPending ? '奖项待确认' : honor.resultLabel ?? (honor.official === false ? (['金牌', '银牌', '铜牌'].includes(honor.medal) ? `打星${honor.medal}` : '') : honor.medal || '');
const resultRank = (honor) => `${escapeHtml(honor.rank || honor.overallRank || "—")}${honor.official === false ? '<small class="result-status">打星 · 非正式</small>' : ""}`;

const renderMembers = (members) => {
  if (!members?.length) return '<span class="unknown">暂无成员记录</span>';
  return members.map(escapeHtml).map((name) => `<span>${name}</span>`).join("");
};

const sourceLink = (source) => source?.url
  ? `<a class="source-link" href="${escapeHtml(source.url)}" target="_blank" rel="noreferrer">${escapeHtml(source.name || "来源")}</a>`
  : '<span class="source-link">待补充</span>';

function contestTitle(event, data) {
  const honors = data.honors.filter(honor => honor.event === event);
  const sources = honors.flatMap(honor => [honor.source, ...(honor.sources || [])]);
  const sourceUrl = sources.find(source => /^https?:\/\/(?:rl\.algoux\.cn\/ranklist\/|(?:board\.)?xcpcio\.com\/(?:board\/)?(?:icpc|ccpc)\/|cpcfinder\.com\/contest\/)/i.test(source?.url || ''))?.url;
  const contestId = honors.map(honor => honor.cpcfinderContestId
    ?? (honor.externalProvider === 'cpcfinder' ? honor.externalContestId : null))
    .find(id => id != null && /^\d+$/.test(String(id)));
  const url = data.contestRanklists?.[event] || sourceUrl
    || (contestId != null ? `https://cpcfinder.com/contest/${contestId}` : '');
  const title = escapeHtml(event);
  return /^https?:\/\//i.test(url)
    ? `<a class="contest-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="查看比赛榜单（新标签页）">${title} <span aria-hidden="true">↗</span></a>`
    : title;
}

function updateNav(route) {
  document.querySelectorAll("[data-route]").forEach((link) => {
    const active = link.dataset.route === route;
    link.classList.toggle("active", active);
    if (link.closest("nav")) link.setAttribute("aria-current", active ? "page" : "false");
  });
  nav.classList.remove("open");
  navToggle.setAttribute("aria-expanded", "false");
}

function navigate(route, push = true) {
  if (!routes.has(route)) route = "home";
  if (push && location.pathname !== `/${route}`) history.pushState({}, "", `/${route}`);
  updateNav(route);
  renderRoute(route);
  if (route === "admin") loadAdminSession();
  if (route === "contests") window.ContestReminders?.load();
  if (route === "resources" && !state.resources && !state.resourcesLoading) loadResources();
  if (['performance', 'elo'].includes(route)) loadAnalytics();
  window.scrollTo({ top: 0, behavior: "instant" });
  app.focus({ preventScroll: true });
}

function medalChart(summary, mode = "grouped") {
  const stacked = mode === "stacked";
  const width = Math.max(1040, summary.length * 56 + 76);
  const height = 340;
  const margin = { top: 30, right: 32, bottom: 48, left: 44 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;
  const maxValue = Math.max(1, ...summary.flatMap((item) => stacked
    ? [(item.gold || 0) + (item.silver || 0) + (item.bronze || 0)]
    : [item.gold, item.silver, item.bronze]));
  const maxY = Math.ceil(maxValue / 3) * 3;
  const groupWidth = chartWidth / Math.max(1, summary.length);
  const slotWidth = Math.min(22, groupWidth * 0.26);
  const barWidth = Math.max(1, slotWidth - 3);
  const x = (index) => margin.left + groupWidth * (index + 0.5);
  const y = (value) => margin.top + chartHeight - (chartHeight * value) / maxY;
  const colors = { gold: "#d8a126", silver: "#9aa2ad", bronze: "#b86d45" };
  const grids = [];
  for (let value = 0; value <= maxY; value += 3) {
    grids.push(`<line x1="${margin.left}" y1="${y(value)}" x2="${width - margin.right}" y2="${y(value)}" stroke="#dfe3e8" />`);
    grids.push(`<text x="${margin.left - 10}" y="${y(value) + 4}" text-anchor="end" fill="#7a838f" font-size="11">${value}</text>`);
  }
  const labels = {gold: '金牌', silver: '银牌', bronze: '铜牌'};
  const series = summary.map((item, index) => {
    let cumulative = 0;
    return ['gold', 'silver', 'bronze'].map((key, medalIndex) => {
      const value = item[key] || 0;
      const previous = cumulative;
      cumulative += value;
      const center = x(index) + (stacked ? 0 : (medalIndex - 1) * slotWidth);
      const rectWidth = stacked ? Math.min(28, groupWidth * 0.52) : barWidth;
      const top = stacked ? cumulative : value;
      const bottom = stacked ? previous : 0;
      const cumulativeLabel = key === 'gold' ? '金牌' : key === 'silver' ? '金+银' : '金+银+铜';
      const title = stacked
        ? `${item.year} 年${labels[key]}：${value} 枚；${cumulativeLabel}：${cumulative} 枚`
        : `${item.year} 年${labels[key]}：${value} 枚`;
      return `<g class="medal-bar${stacked ? ' medal-stack-segment' : ''}" data-year="${escapeHtml(item.year)}" data-medal="${key}"><title>${escapeHtml(title)}</title>
        <rect x="${center - rectWidth / 2}" y="${y(top)}" width="${rectWidth}" height="${y(bottom) - y(top)}" fill="${colors[key]}" />
        ${value > 0 ? `<text x="${center}" y="${y(top) - 7}" text-anchor="middle" fill="#505965" font-size="10">${escapeHtml(stacked ? cumulative : value)}</text>` : ''}</g>`;
    }).join('');
  }).join('');
  const years = summary.map((item, index) => `<text x="${x(index)}" y="${height - 18}" text-anchor="middle" fill="#68717e" font-size="11">${escapeHtml(item.year)}</text>`).join("");
  return `<div class="chart-legend"><span class="gold">金牌</span><span class="silver">银牌</span><span class="bronze">铜牌</span></div>
    <div class="chart-scroller"><svg class="medal-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${stacked ? '年度奖牌累计柱状图' : '年度奖牌数量柱状图'}">${grids.join("")}${series}${years}</svg></div>`;
}

function honorRows(honors) {
  return honors.map((honor) => `<tr>
      <td>${escapeHtml(honor.date)}</td>
      <td>${escapeHtml(honor.location)}</td>
      <td class="team-name">${escapeHtml(honor.team)}</td>
      <td><div class="member-list">${renderMembers(honor.members)}</div></td>
      <td class="medal ${medalClass(honor.medal)}">${escapeHtml(resultMedal(honor))}</td>
      <td>${resultRank(honor)}</td>
      <td>${sourceLink(honor.source)}</td>
    </tr>`).join("");
}

function homePage(data) {
  const recent = [...data.honors].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const total = data.medalSummary.reduce((sum, year) => sum + year.gold + year.silver + year.bronze, 0);
  const gold = data.medalSummary.reduce((sum, year) => sum + year.gold, 0);
  return `<section class="hero-band">
      <div class="hero-inner">
        <div class="hero-copy">
          <span class="eyebrow">Competitive Programming</span>
          <h1>大连理工大学程序设计竞赛队<span>Dalian University of Technology CPC Team</span></h1>
          <p>记录队伍在 ICPC、CCPC 等程序设计竞赛中的成绩、成员与训练轨迹。</p>
        </div>
        <img class="hero-mark" src="/assets/dlut-mark.png" alt="大连理工大学校徽">
      </div>
    </section>
    <section class="metric-strip" aria-label="队伍概览">
      <div class="metric"><strong>${total}</strong><span>${escapeHtml(data.meta.firstYear || '2020')} 年以来奖牌</span></div>
      <div class="metric"><strong>${gold}</strong><span>金牌</span></div>
      <div class="metric"><strong>${escapeHtml(data.meta.bestRank)}</strong><span>区域赛最高正式排名</span></div>
      <div class="metric"><strong>${escapeHtml(data.meta.memberCoverage)}%</strong><span>参赛成员覆盖率</span></div>
    </section>
    <div class="home-content">
      <div class="analytics-entries">
        <a href="/performance" data-route="performance"><span class="eyebrow">Team Performance</span><strong>Performance <span aria-hidden="true">↗</span></strong><span>已解题目最高 Rating、赛站与下一阶段目标</span></a>
        <a href="/elo" data-route="elo"><span class="eyebrow">Historical Rating</span><strong>Elo <span aria-hidden="true">↗</span></strong><span>从历史正式成绩回放每位选手的积分轨迹</span></a>
      </div>
      <section class="section-block">
        <div class="section-heading"><div><span class="eyebrow">Summary</span><h2>年度奖牌统计</h2></div><div class="section-actions">
          <div class="chart-mode-switch" role="group" aria-label="奖牌图表显示方式"><button type="button" data-chart-mode="grouped" aria-pressed="${state.medalChartMode === 'grouped'}">分组</button><button type="button" data-chart-mode="stacked" aria-pressed="${state.medalChartMode === 'stacked'}">累计</button></div>
          <div class="source-status"><i></i><span>更新于 ${escapeHtml(data.meta.updatedAt)}</span></div></div></div>
        <div class="chart-panel">${medalChart(data.medalSummary, state.medalChartMode)}</div>
      </section>
      <section class="section-block">
        <div class="section-heading"><div><span class="eyebrow">Honor</span><h2>最近参赛</h2></div><a href="/honor" data-route="honor">查看全部成绩 ›</a></div>
        <div class="data-table-wrap"><table class="data-table result-table">
          <thead><tr><th>日期</th><th>赛区</th><th>队伍</th><th>成员</th><th>成绩</th><th>排名</th><th>来源</th></tr></thead>
          <tbody>${honorRows(recent)}</tbody>
        </table></div>
      </section>
    </div>`;
}

function honorPage(data) {
  const years = [...new Set(data.honors.map((item) => item.date.slice(0, 4)))].sort().reverse();
  if (state.honorYear !== "all" && !years.includes(state.honorYear)) state.honorYear = "all";
  let filtered = data.honors.filter((item) => state.honorYear === "all" || item.date.startsWith(state.honorYear));
  filtered = filtered.filter((item) => state.honorMedal === "all" || (state.honorMedal === 'unofficial' ? item.official === false : item.official !== false && item.medal === state.honorMedal));
  filtered = filtered.filter((item) => state.honorSchool === "all" || item.school === state.honorSchool);
  const query = state.honorQuery.trim().toLowerCase();
  if (query) filtered = filtered.filter((item) => [item.event, item.team, item.location, ...(item.members || [])].join(" ").toLowerCase().includes(query));
  const grouped = Object.groupBy
    ? Object.groupBy(filtered, (item) => item.event)
    : filtered.reduce((groups, item) => ((groups[item.event] ||= []).push(item), groups), {});
  const sections = Object.entries(grouped).map(([event, rows]) => `<section class="season-section">
      <h2>${contestTitle(event, data)}</h2>
      <p class="contest-caption">${escapeHtml(rows[0].date)} · ${escapeHtml(rows[0].location)}</p>
      <div class="data-table-wrap"><table class="data-table honor-table result-table">
        <thead><tr><th>队伍</th><th>成员</th><th>成绩</th><th>排名</th><th>来源</th></tr></thead>
        <tbody>${rows.map((honor) => `<tr><td class="team-name">${escapeHtml(honor.team)}<small class="result-status" title="${escapeHtml(honor.originalSchool || honor.school)}">${escapeHtml(honor.school)}</small></td><td><div class="member-list">${renderMembers(honor.members)}</div>${!honor.rosterConfirmed ? '<a href="/pending" data-route="pending" class="result-status">待确认成员</a>' : ''}</td><td class="medal ${medalClass(honor.medal)}">${escapeHtml(resultMedal(honor))}</td><td>${resultRank(honor)}</td><td>${sourceLink(honor.source)}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>`).join("");
  return `<div class="page-shell">
      <div class="page-heading"><div><span class="eyebrow">Contest Results</span><h1>参赛成绩</h1><p>ICPC、CCPC 区域赛与总决赛成绩。</p></div><a href="/pending" data-route="pending">待确认成员 · ${(data.pendingHonors || []).length}</a></div>
      <div class="filters">
        <label class="filter-group"><span>成绩</span><select id="honorMedal"><option value="all">全部成绩</option>${["金牌", "银牌", "铜牌", "铁牌"].map((m) => `<option value="${m}" ${state.honorMedal === m ? "selected" : ""}>${m}</option>`).join("")}<option value="unofficial" ${state.honorMedal === 'unofficial' ? 'selected' : ''}>打星队伍</option></select></label>
        <label class="filter-group"><span>所属范围</span><select id="honorSchool"><option value="all">全部范围</option>${schoolGroups.map(school => `<option ${state.honorSchool === school ? 'selected' : ''}>${school}</option>`).join('')}</select></label>
        <label class="filter-group grow"><span>搜索</span><input id="honorQuery" type="search" value="${escapeHtml(state.honorQuery)}" placeholder="比赛、赛区、队伍或成员"></label>
      </div>
      <div class="season-layout">
        <aside class="season-nav" aria-label="赛季筛选"><button type="button" data-year="all" class="${state.honorYear === "all" ? "active" : ""}">全部赛季</button>${years.map((year) => `<button type="button" data-year="${year}" class="${state.honorYear === year ? "active" : ""}">${year}</button>`).join("")}</aside>
        <div>${sections || '<div class="empty-state">没有符合筛选条件的记录</div>'}</div>
      </div>
    </div>`;
}

function pendingTable(data, editable = false, guest = false) {
  const query = state.pendingQuery.trim().toLowerCase();
  const rows = (data.pendingHonors || []).filter(honor =>
    (state.pendingSchool === 'all' || honor.school === state.pendingSchool)
    && (!query || [honor.date, honor.event, honor.team, honor.originalSchool, ...(honor.suggestedMembers || [])].join(' ').toLowerCase().includes(query)));
  return `<div class="filters">
    <label class="filter-group"><span>所属范围</span><select id="pendingSchool"><option value="all">全部范围</option>${schoolGroups.map(school => `<option ${state.pendingSchool === school ? 'selected' : ''}>${school}</option>`).join('')}</select></label>
    <label class="filter-group grow"><span>搜索</span><input id="pendingQuery" type="search" value="${escapeHtml(state.pendingQuery)}" placeholder="年份、比赛、队伍或榜单队员"></label>
    <span class="pending-count">${rows.length} 条待确认</span></div>
    <div class="data-table-wrap"><table class="data-table pending-table"><thead><tr><th>日期</th><th>比赛 / 队伍</th><th>所属范围</th><th>成绩</th><th>排名</th><th>榜单队员</th><th>${editable ? '操作' : guest ? '来源 / 补录' : '来源'}</th></tr></thead><tbody>
    ${rows.map(honor => `<tr><td>${escapeHtml(honor.date)}</td><td><strong>${escapeHtml(honor.team)}</strong><small class="result-status">${escapeHtml(honor.event)}</small></td><td title="${escapeHtml(honor.originalSchool)}">${escapeHtml(honor.school)}</td><td class="medal ${medalClass(honor.medal)}">${escapeHtml(resultMedal(honor))}</td><td>${resultRank(honor)}</td><td><div class="member-list">${renderMembers(honor.suggestedMembers)}</div></td><td>${editable ? `<button type="button" class="admin-button secondary" data-pending-id="${escapeHtml(honor.id)}">补齐成员</button>` : `${sourceLink(honor.source)}${guest ? `<button type="button" class="admin-button secondary guest-roster-button" data-guest-honor="${escapeHtml(honor.id)}">补录成员</button>` : ''}`}${honor.pendingSubmissionCount ? `<small class="result-status">待审核 ${honor.pendingSubmissionCount} 份</small>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="table-empty">没有待确认的成绩</td></tr>'}
    </tbody></table></div>`;
}

function pendingPage(data) {
  const pending = (data.pendingHonors || []).find(honor => honor.id === state.guestPendingId);
  const message = state.guestMessage ? `<div class="admin-message ${state.guestError ? 'error' : ''}" role="status">${escapeHtml(state.guestMessage)}</div>` : '';
  const form = pending ? `<form id="guestRoster" class="admin-form guest-roster-form"><h2>${escapeHtml(pending.team)}</h2>
    <p class="contest-caption">${escapeHtml(pending.date)} · ${escapeHtml(pending.event)} · ${escapeHtml(pending.school)}</p>
    <input name="honorId" type="hidden" value="${escapeHtml(pending.id)}"><div class="admin-fields">
    ${Array.from({length: pending.expectedMembers || 3}, (_, index) => memberInput(`member${index + 1}`, `参赛成员 ${index + 1}`, true, pending.suggestedMembers?.[index] || '', 'guestMembers')).join('')}
    <label class="wide">补录说明 / 依据<textarea name="note" rows="3" maxlength="2000"></textarea></label></div>
    <datalist id="guestMembers">${data.members.filter(member => member.school === pending.school).map(member => `<option value="${escapeHtml(adminMemberLabel(member))}"></option>`).join('')}</datalist>
    <button class="admin-button">提交审核</button><button type="button" id="guestCancel" class="admin-button secondary">取消</button></form>` : '';
  return `<div class="page-shell"><div class="page-heading"><div><span class="eyebrow">Roster Review</span><h1>获奖信息待确认成员</h1></div><a href="/honor" data-route="honor">全部参赛成绩</a></div>${message}${form}${pendingTable(data, false, true)}<div class="pending-footer"><a href="/admin" data-route="admin">数据管理</a></div></div>`;
}

function bindGuestRosterEvents() {
  document.querySelectorAll('[data-guest-honor]').forEach(button => button.addEventListener('click', () => {
    state.guestPendingId = button.dataset.guestHonor;
    state.guestMessage = '';
    renderRoute('pending');
    document.querySelector('#guestRoster')?.scrollIntoView({block: 'start'});
  }));
  document.querySelector('#guestCancel')?.addEventListener('click', () => {
    state.guestPendingId = null;
    renderRoute('pending');
  });
  document.querySelector('#guestRoster')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const values = Object.fromEntries(new FormData(form));
      const response = await fetch('/api/roster-submissions', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({honorId: values.honorId, members: [values.member1, values.member2, values.member3].filter(Boolean).map(adminRosterMember), note: values.note})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      state.guestPendingId = null;
      state.guestMessage = `${result.duplicate ? '相同名单已提交' : '已提交'} · #${result.submissionId} · 等待管理员审核`;
      state.guestError = false;
      const site = await fetch('/api/site', {cache: 'no-store'});
      if (!site.ok) throw new Error('数据刷新失败');
      state.data = await site.json();
      if (routeFromPath() === 'pending') renderRoute('pending');
    } catch (error) {
      state.guestMessage = error.message;
      state.guestError = true;
      button.disabled = false;
      let message = form.querySelector('[role="alert"]');
      if (!message) {
        message = document.createElement('div');
        message.className = 'admin-message error';
        message.setAttribute('role', 'alert');
        form.prepend(message);
      }
      message.textContent = error.message;
    }
  });
}

function bindPendingEvents(route) {
  document.querySelector('#pendingSchool')?.addEventListener('change', event => {
    state.pendingSchool = event.target.value;
    renderRoute(route);
  });
  bindSearchInput('#pendingQuery', 'pendingQuery', route);
}

function bindSearchInput(selector, stateKey, route) {
  const input = document.querySelector(selector);
  if (!input) return;
  let composing = false;
  let timer;
  const schedule = () => {
    window.clearTimeout(timer);
    state[stateKey] = input.value;
    timer = window.setTimeout(() => {
      if (composing || document.querySelector(selector) !== input) return;
      const focused = document.activeElement === input;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      renderRoute(route);
      if (focused) {
        const replacement = document.querySelector(selector);
        replacement?.focus({preventScroll: true});
        if (start != null && end != null) replacement?.setSelectionRange(start, end);
      }
    }, 180);
  };
  input.addEventListener('compositionstart', () => {
    composing = true;
    window.clearTimeout(timer);
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    schedule();
  });
  input.addEventListener('input', event => {
    if (composing || event.isComposing) {
      window.clearTimeout(timer);
      return;
    }
    schedule();
  });
}

const resourceTypeLabels = {pdf: 'PDF', github: 'GitHub', link: '网页'};
const resourceDifficultyLabels = {all: '不限', beginner: '入门', intermediate: '进阶', advanced: '深入'};

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes === 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

async function loadResources() {
  state.resourcesLoading = true;
  state.resourcesError = '';
  if (routeFromPath() === 'resources') renderRoute('resources');
  try {
    const response = await fetch('/api/resources', {cache: 'no-store'});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    state.resources = result;
  } catch (error) {
    state.resourcesError = error.message;
  } finally {
    state.resourcesLoading = false;
    if (routeFromPath() === 'resources') renderRoute('resources');
  }
}

function resourcesPage() {
  if (state.resourcesLoading && !state.resources) {
    return '<div class="page-shell"><div class="page-heading"><div><span class="eyebrow">Knowledge Base</span><h1>训练资料库</h1></div></div><div class="empty-state">正在加载资料索引</div></div>';
  }
  if (state.resourcesError && !state.resources) {
    return `<div class="page-shell"><div class="page-heading"><div><span class="eyebrow">Knowledge Base</span><h1>训练资料库</h1></div></div><div class="empty-state">资料加载失败：${escapeHtml(state.resourcesError)}</div></div>`;
  }
  const source = state.resources || {items: [], categories: [], tags: []};
  const terms = state.resourceQuery.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const items = source.items.filter(item => {
    const haystack = [item.title, item.description, item.category, item.resourceType, item.originalFilename, ...(item.tags || [])]
      .join(' ').normalize('NFKC').toLocaleLowerCase();
    return (state.resourceType === 'all' || item.resourceType === state.resourceType)
      && (state.resourceCategory === 'all' || item.category === state.resourceCategory)
      && (state.resourceDifficulty === 'all' || item.difficulty === state.resourceDifficulty)
      && (state.resourceTag === 'all' || item.tags?.includes(state.resourceTag))
      && terms.every(term => haystack.includes(term));
  });
  const cards = items.map(item => {
    const target = item.resourceType === 'pdf' ? item.openUrl : item.url;
    const secondary = [item.category, resourceDifficultyLabels[item.difficulty], item.resourceType === 'pdf' ? formatFileSize(item.fileSize) : '']
      .filter(Boolean).map(escapeHtml).join(' · ');
    return `<article class="resource-card">
      <div class="resource-card-main"><div class="resource-card-heading"><span class="resource-kind ${item.resourceType}">${escapeHtml(resourceTypeLabels[item.resourceType] || item.resourceType)}</span><h2>${escapeHtml(item.title)}</h2></div>
      <p>${escapeHtml(item.description || '暂无简介')}</p>
      <div class="resource-meta"><span>${secondary}</span><span>更新于 ${escapeHtml(item.updatedAt.slice(0, 10))}</span></div>
      <div class="resource-tags">${(item.tags || []).map(tag => `<button type="button" data-resource-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join('')}</div></div>
      <a class="resource-open" href="${escapeHtml(target)}" target="_blank" rel="noreferrer">${item.resourceType === 'pdf' ? '打开 PDF' : '访问资料'} <span aria-hidden="true">↗</span></a>
    </article>`;
  }).join('');
  return `<div class="page-shell resource-page">
    <div class="page-heading"><div><span class="eyebrow">Knowledge Base</span><h1>训练资料库</h1><p>讲义、题单、代码仓库与高质量外部资料的长期索引。</p></div><div class="resource-count"><strong>${items.length}</strong><span>份资料</span></div></div>
    <div class="resource-search"><label><span class="sr-only">检索资料</span><input id="resourceQuery" type="search" value="${escapeHtml(state.resourceQuery)}" placeholder="搜索标题、简介、分类或标签"></label>
      <select id="resourceType" aria-label="资料类型"><option value="all">全部类型</option>${Object.entries(resourceTypeLabels).map(([value, label]) => `<option value="${value}" ${state.resourceType === value ? 'selected' : ''}>${label}</option>`).join('')}</select>
      <select id="resourceDifficulty" aria-label="资料难度"><option value="all">全部难度</option>${Object.entries(resourceDifficultyLabels).filter(([value]) => value !== 'all').map(([value, label]) => `<option value="${value}" ${state.resourceDifficulty === value ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
    <div class="resource-layout"><aside class="resource-facets" aria-label="资料分类"><strong>分类</strong>
      <button type="button" data-resource-category="all" class="${state.resourceCategory === 'all' ? 'active' : ''}"><span>全部资料</span><small>${source.items.length}</small></button>
      ${source.categories.map(category => `<button type="button" data-resource-category="${escapeHtml(category.name)}" class="${state.resourceCategory === category.name ? 'active' : ''}"><span>${escapeHtml(category.name)}</span><small>${category.count}</small></button>`).join('')}
      ${source.tags.length ? `<strong>常用标签</strong><div class="resource-tag-filter"><button type="button" data-resource-tag="all" class="${state.resourceTag === 'all' ? 'active' : ''}">全部</button>${source.tags.slice(0, 16).map(tag => `<button type="button" data-resource-tag="${escapeHtml(tag.name)}" class="${state.resourceTag === tag.name ? 'active' : ''}">${escapeHtml(tag.name)} <small>${tag.count}</small></button>`).join('')}</div>` : ''}
    </aside><section class="resource-results" aria-live="polite">${cards || '<div class="empty-state">没有符合当前条件的资料</div>'}</section></div>
  </div>`;
}

function bindResourceEvents() {
  bindSearchInput('#resourceQuery', 'resourceQuery', 'resources');
  document.querySelector('#resourceType')?.addEventListener('change', event => {
    state.resourceType = event.target.value;
    renderRoute('resources');
  });
  document.querySelector('#resourceDifficulty')?.addEventListener('change', event => {
    state.resourceDifficulty = event.target.value;
    renderRoute('resources');
  });
  document.querySelectorAll('[data-resource-category]').forEach(button => button.addEventListener('click', () => {
    state.resourceCategory = button.dataset.resourceCategory;
    renderRoute('resources');
  }));
  document.querySelectorAll('[data-resource-tag]').forEach(button => button.addEventListener('click', () => {
    state.resourceTag = button.dataset.resourceTag;
    renderRoute('resources');
  }));
}

function ratingColor(rating) {
  if (rating == null) return "gray";
  if (rating >= 2400) return "red";
  if (rating >= 2100) return "orange";
  if (rating >= 1900) return "purple";
  if (rating >= 1600) return "blue";
  if (rating >= 1400) return "cyan";
  if (rating >= 1200) return "green";
  return "gray";
}

function memberAccounts(member) {
  return member.accounts?.codeforces || (member.handles?.codeforces ? [member.handles.codeforces] : []);
}

function accountLink(account) {
  return `<a class="handle ${ratingColor(account.rating)}" href="https://codeforces.com/profile/${encodeURIComponent(account.handle)}" target="_blank" rel="noreferrer">${escapeHtml(account.handle)}</a>`;
}

function compareMemberMedals(a, b) {
  const aMedals = a.medals || {};
  const bMedals = b.medals || {};
  const aIron = aMedals.iron ?? Infinity;
  const bIron = bMedals.iron ?? Infinity;
  return (bMedals.gold || 0) - (aMedals.gold || 0)
    || (bMedals.silver || 0) - (aMedals.silver || 0)
    || (bMedals.bronze || 0) - (aMedals.bronze || 0)
    || (aIron === bIron ? 0 : aIron - bIron)
    || a.name.localeCompare(b.name, "zh-CN");
}

function guestAccountForm(data) {
  const message = state.guestAccountMessage ? `<div class="admin-message ${state.guestAccountError ? 'error' : ''}" role="status">${escapeHtml(state.guestAccountMessage)}</div>` : '';
  if (!state.guestAccountOpen) return `<div class="directory-actions"><button type="button" id="guestAccountOpen" class="admin-button secondary">补充 CF 账号</button></div>${message}`;
  const draft = state.guestAccountDraft;
  return `${message}<form id="guestAccount" class="admin-form guest-roster-form"><h2>补充 Codeforces 账号</h2><div class="admin-fields">
    ${memberInput('member', '成员', true, draft.member || '', 'guestAccountMembers')}
    <label>Codeforces 账号<input name="handle" required maxlength="100" pattern="[A-Za-z0-9_.\\-]+" autocomplete="off" value="${escapeHtml(draft.handle || '')}"></label>
    <label class="wide">补充说明 / 依据<textarea name="note" rows="3" maxlength="2000">${escapeHtml(draft.note || '')}</textarea></label></div>
    <datalist id="guestAccountMembers">${(data.members || []).map(member => `<option value="${escapeHtml(adminMemberLabel(member))}"></option>`).join('')}</datalist>
    <button class="admin-button">提交审核</button><button type="button" id="guestAccountCancel" class="admin-button secondary">取消</button></form>`;
}

function bindGuestAccountEvents() {
  document.querySelector('#guestAccountOpen')?.addEventListener('click', () => {
    state.guestAccountOpen = true;
    state.guestAccountMessage = '';
    renderRoute('rating');
    document.querySelector('#guestAccount')?.scrollIntoView({block: 'start'});
  });
  document.querySelector('#guestAccountCancel')?.addEventListener('click', () => {
    state.guestAccountOpen = false;
    state.guestAccountDraft = {};
    renderRoute('rating');
  });
  const form = document.querySelector('#guestAccount');
  form?.addEventListener('input', () => {state.guestAccountDraft = Object.fromEntries(new FormData(form));});
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    const values = Object.fromEntries(new FormData(form));
    state.guestAccountDraft = values;
    try {
      const response = await fetch('/api/account-submissions', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({memberId: adminMemberId(values.member.trim()), handle: values.handle.trim(), note: values.note})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      state.guestAccountOpen = false;
      state.guestAccountDraft = {};
      state.guestAccountMessage = `${result.duplicate ? '相同账号申请已提交' : '已提交'} · CF #${result.submissionId} · 等待管理员审核`;
      state.guestAccountError = false;
      if (routeFromPath() === 'rating') renderRoute('rating');
    } catch (error) {
      state.guestAccountMessage = error.message;
      state.guestAccountError = true;
      button.disabled = false;
      let message = form.querySelector('[role="alert"]');
      if (!message) {
        message = document.createElement('div');
        message.className = 'admin-message error';
        message.setAttribute('role', 'alert');
        form.prepend(message);
      }
      message.textContent = error.message;
    }
  });
}

function ratingPage(data) {
  const statusLabel = { current: "近年成员", alumni: "往届成员", unknown: "年代待补", manual: "人工补录" };
  const query = state.memberQuery.trim().toLowerCase();
  const yearFrom = state.memberYearFrom ? Number(state.memberYearFrom) : -Infinity;
  const yearTo = state.memberYearTo ? Number(state.memberYearTo) : Infinity;
  const invalidYears = yearFrom > yearTo;
  const years = [...new Set((data.members || []).flatMap(member => member.participationYears || []))].sort((a, b) => b - a);
  const yearOptions = selected => years.map(year => `<option value="${year}" ${String(year) === selected ? 'selected' : ''}>${year} 年</option>`).join('');
  let members = (data.members || []).filter((member) => {
    if (state.memberSchool !== 'all' && (member.school || '大连理工大学') !== state.memberSchool) return false;
    if (state.memberStatus === "manual" && !member.manual) return false;
    if (state.memberStatus !== "all" && state.memberStatus !== "manual" && member.status !== state.memberStatus) return false;
    if (invalidYears) return false;
    if ((state.memberYearFrom || state.memberYearTo) && !(member.participationYears || []).some(year => year >= yearFrom && year <= yearTo)) return false;
    if (!query) return true;
    return [member.name, ...(member.aliases || []), ...(member.teams || []), ...memberAccounts(member).map(account => account.handle)].join(" ").toLowerCase().includes(query);
  });
  if (state.memberSort === "honors") members.sort((a, b) => b.honorCount - a.honorCount || a.name.localeCompare(b.name, "zh-CN"));
  if (state.memberSort === "medals") members.sort(compareMemberMedals);
  if (state.memberSort === "rating") members.sort((a, b) => (b.handles?.codeforces?.rating ?? -1) - (a.handles?.codeforces?.rating ?? -1) || a.name.localeCompare(b.name, "zh-CN"));
  if (state.memberSort === "maxrating") members.sort((a, b) => (b.handles?.codeforces?.maxRating ?? -1) - (a.handles?.codeforces?.maxRating ?? -1) || a.name.localeCompare(b.name, "zh-CN"));
  if (state.memberSort === "cpcfinder") members.sort((a, b) => (b.cpcfinder?.rating || -1) - (a.cpcfinder?.rating || -1) || a.name.localeCompare(b.name, "zh-CN"));
  const handleCount = (data.members || []).filter((member) => member.handles?.codeforces?.handle).length;
  const publicMemberCount = (data.members || []).filter((member) => member.cpcfinder).length;
  const rows = members.map((member) => {
    const account = member.handles?.codeforces;
    const secondary = memberAccounts(member).slice(1);
    const years = member.firstYear && member.lastYear
      ? (member.firstYear === member.lastYear ? member.firstYear : `${member.firstYear}–${member.lastYear}`)
      : (member.firstYear || member.lastYear || "—");
    const teams = member.teams?.length
      ? `<span class="member-teams" title="${escapeHtml(member.teams.join(" / "))}">${escapeHtml(member.teams.slice(0, 2).join(" / "))}${member.teams.length > 2 ? ` 等 ${member.teams.length} 支` : ""}</span>`
      : '<span class="unknown">待补充</span>';
    const medals = member.medals || {};
    const profile = member.cpcfinder;
    const memberName = profile?.url
      ? `<a class="member-profile-link" title="${escapeHtml((member.aliases || []).join(' / '))}" href="${escapeHtml(profile.url)}" target="_blank" rel="noreferrer">${escapeHtml(member.name)}</a>`
      : `<strong title="${escapeHtml((member.aliases || []).join(' / '))}">${escapeHtml(member.name)}</strong>`;
    const publicRating = profile?.rating == null
      ? "—"
      : `<a class="public-rating" href="${escapeHtml(profile.url)}" target="_blank" rel="noreferrer" title="CPC Finder Rating · 来源排名 ${escapeHtml(profile.rank || "—")}">${escapeHtml(Math.round(profile.rating))}</a>`;
    const accountCell = account
      ? accountLink(account)
      : '<span class="unknown">待补充</span>';
    return `<tr>
      <td>${memberName}${member.manual ? '<span class="manual-tag">人工</span>' : ""}<small class="result-status">${escapeHtml(member.school || '大连理工大学')}</small></td>
      <td>${escapeHtml(statusLabel[member.status] || "成员")}</td>
      <td>${escapeHtml(years)}</td>
      <td>${teams}</td>
      <td><div class="member-medals"><span class="gold">金 ${medals.gold || 0}</span><span class="silver">银 ${medals.silver || 0}</span><span class="bronze">铜 ${medals.bronze || 0}</span><span class="iron">${medals.iron == null ? "铁待补" : `铁 ${medals.iron}`}</span></div></td>
      <td>${publicRating}</td>
      <td>${accountCell}</td>
      <td class="handle ${ratingColor(account?.maxRating)}">${account?.maxRating != null ? escapeHtml(account.maxRating) : "—"}</td>
      <td class="handle ${ratingColor(account?.rating)}" title="${account?.ratingUpdatedAt ? escapeHtml(new Date(account.ratingUpdatedAt).toLocaleString('zh-CN')) : ''}">${account?.rating != null ? escapeHtml(account.rating) : (account?.ratingUpdatedAt ? "未评级" : "—")}</td>
      <td><div class="secondary-accounts">${secondary.length ? secondary.map(item => `<div>${accountLink(item)}<small title="最高 Rating / 当前 Rating">${escapeHtml(item.maxRating ?? '—')} / ${escapeHtml(item.rating ?? '—')}</small></div>`).join('') : '<span class="unknown">—</span>'}</div></td>
    </tr>`;
  }).join("");
  return `<div class="page-shell">
      <div class="page-heading"><div><span class="eyebrow">Members & Rating</span><h1>成员与 Rating</h1><p>成员名册以 CPC Finder 的稳定选手编号为主，并与赛事名单、队内补录合并。</p></div><div class="source-status"><i></i><span>${members.length} 位成员</span></div></div>
      <section class="directory-stats" aria-label="成员数据概览">
        <div><strong>${escapeHtml(data.meta.memberCount)}</strong><span>已收录成员</span></div>
        <div><strong>${publicMemberCount}</strong><span>CPC Finder 名册</span></div>
        <div><strong>${handleCount}</strong><span>已关联 CF 成员</span></div>
        <div><strong>${escapeHtml(data.meta.honorsWithMembers)}</strong><span>含成员的参赛成绩</span></div>
      </section>
      ${guestAccountForm(data)}
      <div class="filters member-filters">
        <label class="filter-group"><span>所属范围</span><select id="memberSchool"><option value="all">全部范围</option>${schoolGroups.map(school => `<option ${state.memberSchool === school ? 'selected' : ''}>${school}</option>`).join('')}</select></label>
        <label class="filter-group"><span>范围</span><select id="memberStatus"><option value="all">全部成员</option><option value="current" ${state.memberStatus === "current" ? "selected" : ""}>近年成员</option><option value="alumni" ${state.memberStatus === "alumni" ? "selected" : ""}>往届成员</option><option value="unknown" ${state.memberStatus === "unknown" ? "selected" : ""}>年代待补</option><option value="manual" ${state.memberStatus === "manual" ? "selected" : ""}>人工补录</option></select></label>
        <label class="filter-group member-year-filter"><span>参赛起始年份</span><select id="memberYearFrom"><option value="">不限</option>${yearOptions(state.memberYearFrom)}</select></label>
        <label class="filter-group member-year-filter"><span>参赛截止年份</span><select id="memberYearTo"><option value="">不限</option>${yearOptions(state.memberYearTo)}</select></label>
        <label class="filter-group"><span>排序</span><select id="memberSort"><option value="recent">最近参赛</option><option value="medals" ${state.memberSort === "medals" ? "selected" : ""}>奖牌榜顺序</option><option value="honors" ${state.memberSort === "honors" ? "selected" : ""}>获奖次数</option><option value="cpcfinder" ${state.memberSort === "cpcfinder" ? "selected" : ""}>CPC Finder Rating</option><option value="maxrating" ${state.memberSort === "maxrating" ? "selected" : ""}>CF 最高 Rating</option><option value="rating" ${state.memberSort === "rating" ? "selected" : ""}>CF 当前 Rating</option></select></label>
        <label class="filter-group grow"><span>搜索</span><input id="memberQuery" type="search" value="${escapeHtml(state.memberQuery)}" placeholder="成员、队伍或 Codeforces 账号"></label>
      </div>
      <p class="member-year-note" ${invalidYears ? 'role="alert"' : ''}>${invalidYears ? '起始年份不能晚于截止年份，请重新选择。' : '年份含起止年份；区间内有参赛记录即入选，奖牌、队伍与参赛年份仍展示全量成绩。'}</p>
      <div class="data-table-wrap"><table class="data-table member-directory-table">
        <thead><tr><th>成员</th><th>类别</th><th>参赛年份</th><th>队伍</th><th>奖牌</th><th>CPC Finder Rating</th><th>CF 主号</th><th>最高 Rating</th><th>当前 Rating</th><th>CF 副号</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="10" class="table-empty">没有符合条件的成员</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

function adminMemberLabel(member) {
  return `${member.name} · #${member.id}${member.school && member.school !== '大连理工大学' ? ` · ${member.school}` : ''}`;
}

function adminMemberId(value) {
  const member = state.data.members.find(item => adminMemberLabel(item) === value);
  if (!member) throw new Error("请选择名单中的成员");
  return member.id;
}

function adminRosterMember(value) {
  const name = value.trim();
  const member = state.data.members.find(item => adminMemberLabel(item) === name);
  return member ? member.id : name;
}

function memberInput(name, label, required = true, value = '', listId = 'adminMembers') {
  return `<label>${label}<input name="${name}" list="${listId}" autocomplete="off" ${required ? 'required' : ''} value="${escapeHtml(value)}" placeholder="姓名或成员 ID"></label>`;
}

const cpcStatusLabel = status => ({pending: '待审核', approved: '已通过', rejected: '已拒绝', revoked: '已撤销'}[status] || status);
const cpcTime = stamp => stamp ? new Date(stamp * 1000).toLocaleString('zh-CN', {hour12: false}) : '—';

function adminCpcPage() {
  const data = state.adminCpcClaims;
  const filters = `<p class="contest-caption">核对 OJ Wall 账号、所选成员及核验说明后审核。结果通常在 5 分钟内同步，也可在提交墙更新认证状态。</p>
    <div class="filters"><label class="filter-group"><span>认证状态</span><select id="cpcClaimStatus">${['pending', 'approved', 'rejected', 'revoked', 'all'].map(status => `<option value="${status}" ${state.adminCpcStatus === status ? 'selected' : ''}>${status === 'all' ? '全部状态' : cpcStatusLabel(status)}</option>`).join('')}</select></label>
    <button type="button" id="cpcClaimsRefresh" class="admin-button secondary" ${state.adminCpcLoading ? 'disabled' : ''}>刷新</button></div>`;
  if (state.adminCpcLoading || !data) return `${filters}<div class="empty-state">${state.adminCpcLoading ? '正在加载成员认证' : '暂无认证数据'}</div>`;
  const claims = data.claims.filter(claim => state.adminCpcStatus === 'all' || claim.status === state.adminCpcStatus);
  const rows = claims.map(claim => {
    const decision = state.adminCpcDecision?.id === claim.id ? state.adminCpcDecision : null;
    const button = (status, label, confirm = false) => `<button type="button" class="admin-button ${status === 'approved' ? '' : 'secondary reject'}" data-cpc-claim="${escapeHtml(claim.id)}" data-cpc-status="${status}" data-cpc-confirm="${confirm}">${label}</button>`;
    const actions = decision ? `${button(decision.status, `确认${{approved: '通过', rejected: '拒绝', revoked: '撤销'}[decision.status]}`, true)}<button type="button" class="admin-button secondary" data-cpc-cancel>取消</button>`
      : claim.status === 'pending' ? `${button('approved', '通过')}${button('rejected', '拒绝')}` : claim.status === 'approved' ? button('revoked', '撤销认证') : '';
    return `<article class="review-item"><div class="review-contest"><h3>${escapeHtml(claim.member_name)} · 成员认证</h3><p>${escapeHtml(claim.school)} · 成员 #${escapeHtml(claim.member_id ?? '—')}</p>
      <p>OJ Wall 账号：<strong>${escapeHtml(claim.account_name)}</strong></p><p class="review-note">核验说明：${escapeHtml(claim.note)}</p>
      <details><summary>申请标识与审核记录</summary><p>申请：${escapeHtml(claim.id)}</p><p>来源站点：${escapeHtml(claim.client)}</p><p>账号标识：${escapeHtml(claim.subject)}</p>
      ${(claim.history || []).map(item => `<p>${escapeHtml(cpcTime(item.created))} · ${escapeHtml(item.reviewer)} · ${escapeHtml(cpcStatusLabel(item.status))}</p>`).join('') || '<p>尚无审核记录</p>'}</details></div>
      <div class="review-roster"><strong>${escapeHtml(cpcStatusLabel(claim.status))}</strong><p>${escapeHtml(cpcTime(claim.updated))}</p>${claim.reviewer ? `<p>审核者：${escapeHtml(claim.reviewer)}</p>` : ''}</div>
      <div class="review-actions">${actions}</div></article>`;
  }).join('');
  return `${filters}<p class="contest-caption">待审核 ${data.pending_count} 份 · 当前显示 ${claims.length} 份</p><div class="review-list">${rows || '<div class="empty-state">没有符合条件的成员认证申请</div>'}</div>`;
}

async function loadAdminCpcClaims() {
  const request = ++state.adminCpcRequest;
  state.adminCpcLoading = true;
  if (routeFromPath() === 'admin' && state.adminView === 'cpc') renderRoute('admin');
  try {
    const response = await fetch('/api/admin/cpc-claims', {cache: 'no-store'});
    const result = await response.json();
    if (request !== state.adminCpcRequest) return;
    if (!response.ok) {
      if (response.status === 401) state.adminSession = null;
      throw new Error(result.error || '成员认证加载失败');
    }
    state.adminCpcClaims = result;
  } catch (error) {
    if (request !== state.adminCpcRequest) return;
    state.adminMessage = error.message;
    state.adminError = true;
  } finally {
    if (request === state.adminCpcRequest) {
      state.adminCpcLoading = false;
      if (routeFromPath() === 'admin' && state.adminView === 'cpc') renderRoute('admin');
    }
  }
}

function adminReviewPage() {
  const data = state.adminReviews;
  const statuses = [['pending', '待审核'], ['approved', '已通过'], ['rejected', '不通过'], ['superseded', '已失效'], ['all', '全部状态']];
  const filters = `<div class="filters"><label class="filter-group"><span>补录类型</span><select id="reviewKind"><option value="roster" ${state.adminReviewKind === 'roster' ? 'selected' : ''}>参赛成员</option><option value="account" ${state.adminReviewKind === 'account' ? 'selected' : ''}>CF 账号</option></select></label>
    <label class="filter-group"><span>审核状态</span><select id="reviewStatus">${statuses.map(([value, label]) => `<option value="${value}" ${state.adminReviewStatus === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="filter-group"><span>所属范围</span><select id="reviewSchool"><option value="all">全部范围</option>${schoolGroups.map(school => `<option ${state.adminReviewSchool === school ? 'selected' : ''}>${school}</option>`).join('')}</select></label>
    <button type="button" id="reviewRefresh" class="admin-button secondary" ${state.adminReviewsLoading ? 'disabled' : ''}>刷新</button></div>`;
  if (state.adminReviewsLoading || !data) return `${filters}<div class="empty-state">${state.adminReviewsLoading ? '正在加载审核队列' : '暂无审核数据'}</div>`;
  const rows = data.submissions.map(proposal => `<article class="review-item">
    <div class="review-contest">${data.kind === 'account' ? `<h3>${escapeHtml(proposal.memberName)} · CF 账号补充</h3><p>${escapeHtml(proposal.school)} · 成员 #${proposal.memberId}</p><p>已有账号：${escapeHtml((proposal.existingAccounts || []).join(' / ') || '—')}</p>` : `<h3>${escapeHtml(proposal.team)}</h3><p>${escapeHtml(proposal.date)} · ${escapeHtml(proposal.event)}</p>
      <p>${escapeHtml(proposal.school)} · <span class="medal ${medalClass(proposal.medal)}">${escapeHtml(proposal.medal)}</span> · ${escapeHtml(proposal.rank || '—')}</p>
      `}<small>${data.kind === 'account' ? 'CF ' : ''}#${proposal.id} · ${escapeHtml(proposal.submittedAt)}</small>
      ${proposal.note ? `<details><summary>补录说明</summary><p class="review-note">${escapeHtml(proposal.note)}</p></details>` : ''}</div>
    ${data.kind === 'account' ? `<div class="review-roster">${accountLink({handle: proposal.handle})}</div>` : `<ol class="review-roster">${proposal.members.map(member => `<li>${escapeHtml(member.name)} <small>${member.newMember ? '姓名补录' : `#${member.value}`}</small></li>`).join('')}</ol>`}
    <div class="review-actions">${proposal.status === 'pending' ? `<button type="button" class="admin-button" data-review-id="${proposal.id}" data-review-kind="${data.kind || 'roster'}" data-approve="true">通过</button><button type="button" class="admin-button secondary reject" data-review-id="${proposal.id}" data-review-kind="${data.kind || 'roster'}" data-approve="false">不通过</button>` : `<strong>${statuses.find(([value]) => value === proposal.status)?.[1] || ''}</strong><small>${escapeHtml(proposal.reviewer || '')} ${escapeHtml(proposal.reviewedAt || '')}</small>${proposal.reviewNote ? `<small>${escapeHtml(proposal.reviewNote)}</small>` : ''}`}</div>
    </article>`).join('');
  return `${filters}<div class="review-list">${rows || '<div class="empty-state">没有符合条件的补录提案</div>'}</div><div class="review-pagination">
    <span>${data.total} 份 · ${data.page} / ${data.pages} 页</span><button type="button" class="admin-button secondary" data-review-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>上一页</button>
    <button type="button" class="admin-button secondary" data-review-page="${data.page + 1}" ${data.page >= data.pages ? 'disabled' : ''}>下一页</button></div>`;
}

async function loadAdminReviews() {
  const request = ++state.adminReviewRequest;
  state.adminReviewsLoading = true;
  if (routeFromPath() === 'admin' && state.adminView === 'reviews') renderRoute('admin');
  try {
    const response = await fetch(`/api/admin/submissions?kind=${state.adminReviewKind}&status=${state.adminReviewStatus}&page=${state.adminReviewPage}&school=${encodeURIComponent(state.adminReviewSchool)}`, {cache: 'no-store'});
    if (request !== state.adminReviewRequest) return;
    if (!response.ok) {
      if (response.status === 401) state.adminSession = null;
      throw new Error('审核队列加载失败');
    }
    const data = await response.json();
    if (request !== state.adminReviewRequest) return;
    state.adminReviews = data;
    state.adminReviewPage = data.page;
  } catch (error) {
    if (request !== state.adminReviewRequest) return;
    state.adminMessage = error.message;
    state.adminError = true;
  } finally {
    if (request === state.adminReviewRequest) {
      state.adminReviewsLoading = false;
      if (routeFromPath() === 'admin' && state.adminView === 'reviews') renderRoute('admin');
      if (!state.adminSession) await loadAdminSession();
    }
  }
}

function adminAccountPage(data) {
  const editing = state.adminAccountEdit;
  const member = data.members.find(item => item.id === editing?.memberId);
  const rows = data.members.filter(item => state.adminAccountMember === 'all' || String(item.id) === state.adminAccountMember)
    .flatMap(item => memberAccounts(item).map((account, index) => {
      const deleting = state.adminAccountDelete?.memberId === item.id && state.adminAccountDelete?.handle === account.handle;
      const attributes = `data-member-id="${item.id}" data-handle="${escapeHtml(account.handle)}"`;
      return `<tr><td>${escapeHtml(item.name)}<small class="result-status">${escapeHtml(item.school || '大连理工大学')}</small></td>
        <td>${accountLink(account)}</td><td>${index === 0 ? '主号' : '副号'}</td>
        <td>${escapeHtml(account.maxRating ?? '—')}</td><td>${escapeHtml(account.rating ?? '—')}</td>
        <td><div class="account-actions">${deleting
          ? `<button type="button" class="admin-button danger" data-account-delete="confirm" ${attributes}>确认删除</button><button type="button" class="admin-button secondary" data-account-cancel-delete>取消</button>`
          : `<button type="button" class="admin-button secondary" data-account-edit ${attributes}>修改</button><button type="button" class="admin-button danger" data-account-delete="ask" ${attributes}>删除</button>`}</div></td></tr>`;
    })).join('');
  return `${editing && member ? `<form id="adminEditAccount" class="admin-form"><h2>修改 Codeforces 账号</h2>
      <input name="memberId" type="hidden" value="${member.id}"><input name="oldHandle" type="hidden" value="${escapeHtml(editing.handle)}">
      <div class="admin-fields"><label>成员<input readonly value="${escapeHtml(adminMemberLabel(member))}"></label>
      <label>Codeforces 账号<input name="handle" required maxlength="100" autocomplete="off" value="${escapeHtml(editing.handle)}"></label></div>
      <button class="admin-button">保存修改</button><button id="adminCancelAccountEdit" type="button" class="admin-button secondary">取消</button></form>` : ''}
    <form id="adminAccount" class="admin-form"><h2>追加 Codeforces 账号</h2><div class="admin-fields">
      ${memberInput('member', '成员')}<label>Codeforces 账号<input name="handle" required maxlength="100" autocomplete="off"></label>
      </div><button class="admin-button">保存账号</button><button id="adminRefreshRatings" class="admin-button secondary" type="button">更新全部 Rating</button></form>
    <section class="admin-recent"><h2>已有 Codeforces 账号</h2><div class="filters">
      <label class="filter-group"><span>成员</span><select id="adminAccountMember"><option value="all">全部成员</option>${data.members.filter(item => memberAccounts(item).length)
        .map(item => `<option value="${item.id}" ${String(item.id) === state.adminAccountMember ? 'selected' : ''}>${escapeHtml(adminMemberLabel(item))}</option>`).join('')}</select></label></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>成员</th><th>Codeforces</th><th>主副号</th><th>最高 Rating</th><th>当前 Rating</th><th>操作</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" class="table-empty">暂无账号</td></tr>'}</tbody></table></div></section>`;
}

function unknownMedalInput(honor) {
  return honor.medalPending ? `<label>成绩<select name="medal"><option value="">奖项待确认</option>${['金牌', '银牌', '铜牌', '铁牌'].map(medal => `<option>${medal}</option>`).join('')}</select></label>` : '';
}

function adminRosterPage(data) {
  const rows = (data.honors || []).filter(honor => honor.rosterEditable
    && (state.adminRosterSchool === 'all' || honor.school === state.adminRosterSchool)
    && [honor.date, honor.event, honor.team, ...(honor.members || [])].join(' ').toLowerCase().includes(state.adminRosterQuery.toLowerCase()));
  const selected = (data.honors || []).find(honor => honor.id === state.adminRosterId && honor.rosterEditable);
  const form = selected ? `<form id="adminEditMembers" class="admin-form"><h2>${escapeHtml(selected.team)}</h2>
    <p class="contest-caption">${escapeHtml(selected.date)} · ${escapeHtml(selected.event)} · ${escapeHtml(selected.school)}</p>
    <input name="honorId" type="hidden" value="${escapeHtml(selected.id)}"><div class="admin-fields">
    <label class="wide">队名<input name="team" required maxlength="200" value="${escapeHtml(selected.team)}"></label>
    ${unknownMedalInput(selected)}
    ${Array.from({length: selected.expectedMembers || selected.members.length}, (_, index) => {
      const detail = selected.memberDetails?.[index];
      const member = detail && data.members.find(item => item.id === detail.id);
      return memberInput(`member${index + 1}`, `参赛成员 ${index + 1}`, true, member ? adminMemberLabel(member) : selected.members[index] || '');
    }).join('')}</div><button class="admin-button">保存队名和名单修改</button><button id="adminCancelRosterEdit" type="button" class="admin-button secondary">取消</button></form>` : '';
  return `${form}<section class="admin-recent"><h2>已补录名单</h2><form id="adminRosterFilter" class="filters">
    <label class="filter-group"><span>所属范围</span><select id="adminRosterSchool">${[['all', '全部范围'], ...schoolGroups.map(school => [school, school])]
      .map(([value, label]) => `<option value="${value}" ${state.adminRosterSchool === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="filter-group grow"><span>搜索</span><input name="query" value="${escapeHtml(state.adminRosterQuery)}" placeholder="比赛、队伍或成员"></label><button class="admin-button">搜索</button></form>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>日期</th><th>比赛 / 队伍</th><th>所属范围</th><th>成员</th><th>操作</th></tr></thead>
    <tbody>${rows.map(honor => `<tr><td>${escapeHtml(honor.date)}</td><td><strong>${escapeHtml(honor.team)}</strong><small class="result-status">${escapeHtml(honor.event)}</small></td>
      <td>${escapeHtml(honor.school)}</td><td><div class="member-list">${renderMembers(honor.members)}</div></td><td><button type="button" class="admin-button secondary" data-roster-edit="${escapeHtml(honor.id)}">修改队名 / 成员</button></td></tr>`).join('') || '<tr><td colspan="5" class="table-empty">暂无符合条件的已补录名单</td></tr>'}</tbody></table></div></section>`;
}

function adminResourcePage() {
  if (!state.adminResources) return '<div class="empty-state">正在加载资料索引</div>';
  const items = state.adminResources.items || [];
  const categoryCounts = items.reduce((counts, item) => counts.set(item.category, (counts.get(item.category) || 0) + 1), new Map());
  const categories = [...categoryCounts].sort(([left], [right]) => left.localeCompare(right, 'zh-CN'));
  const editing = items.find(item => item.id === state.adminResourceEdit);
  const kind = editing?.resourceType || state.adminResourceKind;
  const pdfRepository = state.adminResources.pdfRepository || {};
  const value = (field, fallback = '') => escapeHtml(editing?.[field] ?? fallback);
  const rows = items.map(item => {
    const deleting = state.adminResourceDelete === item.id;
    return `<tr><td><strong>${escapeHtml(item.title)}</strong><small class="result-status">${escapeHtml(item.description || '暂无简介')}</small></td>
      <td>${escapeHtml(resourceTypeLabels[item.resourceType] || item.resourceType)}</td><td>${escapeHtml(item.category)}</td>
      <td>${item.published ? '已发布' : '草稿'}</td><td><div class="account-actions">${deleting
        ? `<button type="button" class="admin-button danger" data-resource-delete="confirm" data-resource-id="${item.id}">确认删除</button><button type="button" class="admin-button secondary" data-resource-delete-cancel>取消</button>`
        : `<button type="button" class="admin-button secondary" data-resource-edit="${item.id}">编辑</button><button type="button" class="admin-button danger" data-resource-delete="ask" data-resource-id="${item.id}">删除</button>`}</div></td></tr>`;
  }).join('');
  const fileField = `<label id="resourcePdfField" class="wide" ${kind === 'pdf' ? '' : 'hidden'}>Git LFS 文件路径
      <input name="pdfPath" maxlength="500" value="${value('pdfPath')}" placeholder="resources/pdfs/graph/network-flow.pdf" ${kind === 'pdf' ? 'required' : ''}>
      <small>${pdfRepository.repositoryUrl ? `<a href="${escapeHtml(pdfRepository.repositoryUrl)}" target="_blank" rel="noreferrer">${escapeHtml(pdfRepository.repository)} · ${escapeHtml(pdfRepository.branch)}</a>` : 'GitHub LFS'}，仅保存仓库路径。</small>
    </label>`;
  const categoryManager = categories.length ? `<section class="admin-recent"><h2>分类管理</h2>
    <form id="adminResourceCategoryRename" class="admin-form"><div class="admin-fields">
      <label>现有分类<select name="oldName" required>${categories.map(([name, count]) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}（${count}）</option>`).join('')}</select></label>
      <label>新名称<input name="newName" required maxlength="80"></label>
    </div><button class="admin-button">重命名</button></form></section>` : '';
  const suggestedCategories = [...new Set(['算法与数据结构', '数学', '图论', '动态规划', '字符串', '竞赛经验', '题单', '工程与工具', '其他', ...categories.map(([name]) => name)])];
  return `<form id="adminResource" class="admin-form resource-admin-form"><h2>${editing ? '编辑资料' : '添加资料'}</h2>
    <div class="admin-fields"><label>标题<input name="title" required maxlength="200" value="${value('title')}"></label>
      <label>类型<select name="resourceType" ${editing?.resourceType === 'pdf' ? 'disabled' : ''}>${Object.entries(resourceTypeLabels).map(([type, label]) => `<option value="${type}" ${kind === type ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label>分类<input name="category" required maxlength="80" list="resourceCategories" value="${value('category', '算法与数据结构')}"></label>
      <label>难度<select name="difficulty">${Object.entries(resourceDifficultyLabels).map(([difficulty, label]) => `<option value="${difficulty}" ${(editing?.difficulty || 'all') === difficulty ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="wide">简介<textarea name="description" rows="4" maxlength="2000">${value('description')}</textarea></label>
      <label class="wide">标签<input name="tags" maxlength="500" value="${escapeHtml((editing?.tags || []).join(', '))}" placeholder="图论, 最短路, 模板"></label>
      ${fileField}
      <label id="resourceUrlField" class="wide" ${kind === 'pdf' ? 'hidden' : ''}>资料链接<input name="url" type="url" maxlength="2000" value="${value('url')}" ${kind === 'pdf' ? '' : 'required'} placeholder="https://github.com/..."></label>
      <label class="admin-checkbox wide"><input name="published" type="checkbox" ${editing?.published === false ? '' : 'checked'}>立即公开</label>
    </div><button id="adminResourceSave" class="admin-button">${editing ? '保存修改' : '保存资料'}</button>${editing ? '<button id="adminCancelResourceEdit" type="button" class="admin-button secondary">取消</button>' : ''}</form>
    <datalist id="resourceCategories">${suggestedCategories.map(name => `<option value="${escapeHtml(name)}"></option>`).join('')}</datalist>
    ${categoryManager}
    <section class="admin-recent"><h2>资料索引</h2><div class="data-table-wrap"><table class="data-table resource-admin-table"><thead><tr><th>资料</th><th>类型</th><th>分类</th><th>状态</th><th>操作</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="table-empty">暂无资料</td></tr>'}</tbody></table></div></section>`;
}

function adminDiffPage() {
  const data = state.adminDiffs;
  const sync = data?.sync;
  const labels = {event: '赛事', series: '系列', date: '日期', team: '队名', medal: '奖牌', rank: '正式排名', overallRank: '总榜排名', official: '正式参赛', members: '队员', identity: '记录身份需人工核对'};
  const value = (record, field) => {
    const item = field === 'members' ? (record.members?.length ? record.members : record.suggestedMembers) : record[field];
    return Array.isArray(item) ? item.map(name => {
      const detail = record.memberDetails?.find(member => member.name === name);
      return detail?.externalId ? `${name}（${detail.externalId}）` : name;
    }).join('、') || '未收录' : typeof item === 'boolean' ? (item ? '正式' : '打星') : item || '未收录';
  };
  const formatTime = stamp => stamp ? new Date(stamp).toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai', hour12: false}) : '尚未执行';
  const summary = sync?.summary;
  const header = `<section class="admin-recent"><h2>每日榜单同步与差异合并</h2><p class="contest-caption">每天检查 CPC Finder 和 RankLand。新增成绩直接补录；已有成绩绝不自动覆盖。下方逐字段比较，整条选择 A 或 B；来源没有名单时不清空现有名单。</p>
    <p>最近执行：${escapeHtml(formatTime(sync?.lastFinishedAt))}（北京时间） · ${escapeHtml(({ok: '成功', partial: '部分来源失败，等待重试', failed: '失败，保留原数据', running: '正在同步'})[sync?.status] || '未执行')}${summary ? ` · 新增 ${summary.added} 条 · 新差异 ${summary.diffsCreated} 条` : ''}</p>
    ${sync?.error ? `<p class="admin-message error">${escapeHtml(sync.error)}</p>` : ''}${Object.entries(sync?.sourceErrors || {}).map(([provider, error]) => `<p class="admin-message error">${escapeHtml(provider)}：${escapeHtml(error)}</p>`).join('')}
    <div class="filters"><label class="filter-group"><span>差异状态</span><select id="diffStatus">${[['pending', '待取舍'], ['closed', '已处理'], ['all', '全部']].map(([status, label]) => `<option value="${status}" ${state.adminDiffStatus === status ? 'selected' : ''}>${label}</option>`).join('')}</select></label><button type="button" id="diffRefresh" class="admin-button secondary" ${state.adminDiffLoading ? 'disabled' : ''}>刷新</button></div></section>`;
  if (!data || state.adminDiffLoading) return `${header}<div class="empty-state">${state.adminDiffLoading ? '加载差异中…' : '暂无差异数据'}</div>`;
  const items = data.items.map(item => {
    const decision = state.adminDiffDecision?.id === item.id ? state.adminDiffDecision.choice : null;
    const choiceButton = (choice, label) => `<button type="button" class="admin-button ${choice === 'a' ? 'secondary' : ''}" data-diff-id="${item.id}" data-diff-choice="${choice}" data-diff-confirm="${decision === choice}">${label}</button>`;
    const actions = item.status !== 'pending' ? `<p>处理结果：${escapeHtml(({kept: '保留 A', applied: '接受 B', superseded: '来源或当前数据已变化，此差异已过期'})[item.status] || item.status)} · ${escapeHtml(item.reviewer || '系统')} · ${escapeHtml(formatTime(item.reviewed_at ? item.reviewed_at.replace(' ', 'T') + 'Z' : null))}</p>` : decision
      ? `${choiceButton(decision, decision === 'a' ? '确认保留 A' : '确认接受 B')}<button type="button" class="admin-button secondary" data-diff-cancel>取消</button>`
      : `${choiceButton('a', 'A · 保留网站当前值')}${item.honor_id ? choiceButton('b', 'B · 接受来源变更') : '<span>请先在“参赛成绩”中核对或补录，再保留 A。</span>'}`;
    return `<article class="review-item result-diff"><div class="review-contest"><h3>#${item.id} · ${escapeHtml(item.after.team)}</h3><p>${escapeHtml(item.after.date)} · ${escapeHtml(item.after.event)} · ${escapeHtml(item.provider)}</p><p>A：${sourceLink(item.before.source)}　B：${sourceLink(item.after.source)}</p>${!item.honor_id ? '<p class="admin-message error">身份匹配有歧义，已阻止自动新增。请先人工核对，避免制造重复记录。</p>' : ''}</div>
      <div class="data-table-wrap"><table class="data-table diff-table"><thead><tr><th>变化字段</th><th>A · 网站当前值</th><th>B · 来源新值</th></tr></thead><tbody>${item.fields.map(field => `<tr><th>${escapeHtml(labels[field] || field)}</th><td>${escapeHtml(value(item.before, field))}</td><td>${escapeHtml(value(item.after, field))}</td></tr>`).join('')}</tbody></table></div><div class="review-actions">${actions}</div></article>`;
  }).join('') || '<div class="empty-state">没有需要取舍的差异，网站当前数据保持不变。</div>';
  return `${header}<div class="review-list">${items}</div><div class="review-pagination"><span>第 ${data.page} / ${data.pages} 页 · 共 ${data.total} 项</span>${data.page > 1 ? `<button type="button" class="admin-button secondary" data-diff-page="${data.page - 1}">上一页</button>` : ''}${data.page < data.pages ? `<button type="button" class="admin-button secondary" data-diff-page="${data.page + 1}">下一页</button>` : ''}</div>`;
}

async function loadAdminDiffs() {
  const request = ++state.adminDiffRequest;
  state.adminDiffLoading = true;
  if (routeFromPath() === 'admin' && state.adminView === 'diffs') renderRoute('admin');
  try {
    const response = await fetch(`/api/admin/result-diffs?status=${state.adminDiffStatus}&page=${state.adminDiffPage}`, {cache: 'no-store'});
    const result = await response.json();
    if (request !== state.adminDiffRequest) return;
    if (!response.ok) throw new Error(result.error || '差异队列加载失败');
    state.adminDiffs = result;
  } catch (error) {
    if (request !== state.adminDiffRequest) return;
    state.adminMessage = error.message;
    state.adminError = true;
  } finally {
    if (request === state.adminDiffRequest) {
      state.adminDiffLoading = false;
      if (routeFromPath() === 'admin' && state.adminView === 'diffs') renderRoute('admin');
    }
  }
}

function adminPage(data) {
  const session = state.adminSession;
  const message = state.adminMessage ? `<div class="admin-message ${state.adminError ? 'error' : ''}" role="status">${escapeHtml(state.adminMessage)}</div>` : "";
  const heading = `<div class="page-heading"><div><span class="eyebrow">Admin</span><h1>数据管理</h1></div>${session?.authenticated ? `<div class="admin-session"><span>${escapeHtml(session.username)}</span><button id="adminLogout" class="admin-button secondary" type="button">退出登录</button></div>` : ''}</div>`;
  if (!session) return `<div class="page-shell">${heading}<div class="empty-state">正在验证登录状态</div>${message}</div>`;
  if (!session.authenticated) return `<div class="page-shell">${heading}${message}<form id="adminLogin" class="admin-login">
    ${!session.enabled ? '<div class="admin-message error">管理员账号尚未配置</div>' : ''}
    <label>账号<input name="username" autocomplete="username" required value="admin" maxlength="100"></label>
    <label>密码<input name="password" type="password" autocomplete="current-password" required maxlength="512"></label>
    <button class="admin-button" ${!session.enabled ? 'disabled' : ''}>登录</button>
  </form></div>`;
  const options = data.members.map(member => `<option value="${escapeHtml(adminMemberLabel(member))}"></option>`).join('');
  const forms = {
    members: `<form id="adminMember" class="admin-form">
      <h2>补录成员</h2><div class="admin-fields">
      <label>姓名<input name="name" required maxlength="150"></label>
      <label>类别<select name="status"><option value="alumni">往届成员</option><option value="current">近年成员</option><option value="unknown">年代待补</option></select></label>
      <label>所属范围<select name="school">${schoolGroups.map(school => `<option>${school}</option>`).join('')}</select></label>
      <label>入学年份<input name="entryYear" type="number" min="1900" max="2046"></label>
      <label>毕业年份<input name="graduationYear" type="number" min="1900" max="2046"></label>
      <label class="wide">内部备注<textarea name="notes" rows="3" maxlength="2000"></textarea></label>
      <label class="admin-checkbox wide"><input name="allowSameName" type="checkbox">独立的同名成员</label>
      </div><button class="admin-button">保存成员</button></form>`,
    accounts: adminAccountPage(data),
    names: `<form id="adminName" class="admin-form"><h2>姓名映射</h2><div class="admin-fields">
      ${memberInput('member', '成员')}<label>显示姓名<input name="displayName" required maxlength="150"></label>
      <label class="wide">报名别名<textarea name="aliases" rows="3" placeholder="Fangyu Bu" maxlength="3000"></textarea></label>
      </div><button class="admin-button">保存映射</button></form>`,
    honors: `<form id="adminHonor" class="admin-form"><h2>补录参赛成绩</h2><div class="admin-fields">
      <label>比赛名称<input name="event" required maxlength="300"></label><label>日期<input name="date" type="date" required></label>
      <label>赛事<select name="series"><option>ICPC</option><option>CCPC</option><option>其他</option></select></label><label>赛区<input name="location" maxlength="150"></label>
      <label>队伍<input name="team" required maxlength="200"></label><label>成绩<select name="medal"><option>金牌</option><option>银牌</option><option>铜牌</option><option>铁牌</option></select></label>
      ${memberInput('member1', '成员 1')}${memberInput('member2', '成员 2', false)}${memberInput('member3', '成员 3', false)}
      <label>排名<input name="rank" maxlength="100" placeholder="11 / 200"></label><label class="wide">来源链接<input name="sourceUrl" type="url" maxlength="1500"></label>
    </div><button class="admin-button">保存成绩</button></form>`,
  };
  const pending = (data.pendingHonors || []).find(honor => honor.id === state.pendingId);
  forms.pending = `${pending ? `<form id="adminConfirmMembers" class="admin-form"><h2>${escapeHtml(pending.team)}</h2><p class="contest-caption">${escapeHtml(pending.date)} · ${escapeHtml(pending.event)} · ${escapeHtml(pending.school)}</p><p class="contest-caption">${sourceLink(pending.source)}${pending.suggestedMembers?.length ? ` · 榜单队员：${pending.suggestedMembers.map(escapeHtml).join('、')}` : ''}</p><input name="honorId" type="hidden" value="${escapeHtml(pending.id)}"><div class="admin-fields">${unknownMedalInput(pending)}${Array.from({length: pending.expectedMembers || 3}, (_, index) => memberInput(`member${index + 1}`, `参赛成员 ${index + 1}`, true, pending.suggestedMembers?.[index] || '')).join('')}</div><button class="admin-button">确认成员</button></form>` : ''}${pendingTable(data, true)}`;
  forms.resources = adminResourcePage();
  forms.training = adminTrainingPage();
  forms.contests = window.ContestReminders?.adminPage() || "";
  forms.reviews = adminReviewPage();
  forms.cpc = adminCpcPage();
  forms.rosters = adminRosterPage(data);
  forms.diffs = adminDiffPage();
  forms.photos = '<div id="adminPhotosRoot"></div>';
  return `<div class="page-shell">${heading}${message}<div class="admin-tabs" role="tablist" aria-label="管理项目">
    ${[['members','成员'],['accounts','账号'],['names','姓名映射'],['honors','参赛成绩'],['resources','资料库'],['photos','比赛照片'],['training','训练入口'],['contests','Contests'],['pending',`待确认成员 · ${(data.pendingHonors || []).length}`],['rosters','已补录名单'],['reviews',`游客审核${state.adminReviews ? ` · ${state.adminReviews.totalPendingCount ?? state.adminReviews.pendingCount}` : ''}`],['diffs',`榜单差异${state.adminDiffs ? ` · ${state.adminDiffs.pendingCount}` : ''}`],['cpc',`成员认证${state.adminCpcClaims ? ` · ${state.adminCpcClaims.pending_count}` : ''}`]].map(([view,label]) => `<button type="button" role="tab" aria-selected="${state.adminView === view}" data-admin-view="${view}">${label}</button>`).join('')}
    </div><datalist id="adminMembers">${options}</datalist>${forms[state.adminView]}
    ${['resources', 'training', 'contests', 'cpc', 'diffs', 'photos'].includes(state.adminView) ? '' : `<section class="admin-recent"><h2>人工补录成员</h2><div class="data-table-wrap"><table class="data-table"><thead><tr><th>ID</th><th>姓名</th><th>入学年份</th><th>毕业年份</th><th>Codeforces</th></tr></thead><tbody>
    ${data.members.filter(member => member.manual).map(member => `<tr><td>${member.id}</td><td>${escapeHtml(member.name)}</td><td>${escapeHtml(member.entryYear || '—')}</td><td>${escapeHtml(member.graduationYear || '—')}</td><td>${memberAccounts(member).map(accountLink).join(' / ') || '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="table-empty">暂无人工补录成员</td></tr>'}
    </tbody></table></div></section>`}</div>`;
}

async function loadAdminSession() {
  try {
    const response = await fetch('/api/admin/session', {cache: 'no-store'});
    if (!response.ok) throw new Error('登录状态加载失败');
    state.adminSession = await response.json();
    if (state.adminSession.authenticated) await Promise.all([loadAdminReviews(), loadAdminResources(), loadAdminTraining(), loadAdminCpcClaims(), loadAdminDiffs(), window.ContestReminders?.loadAdmin()]);
    else {
      state.adminDiffs = null;
      state.adminDiffDecision = null;
      state.adminDiffLoading = false;
      ++state.adminDiffRequest;
      state.adminReviews = null;
      state.adminResources = null;
      state.adminTraining = null;
      window.ContestReminders?.resetAdmin();
      state.adminTrainingEdit = null;
      state.adminReviewsLoading = false;
      ++state.adminReviewRequest;
      state.adminCpcClaims = null;
      state.adminCpcDecision = null;
      state.adminCpcLoading = false;
      ++state.adminCpcRequest;
    }
  } catch (error) {
    state.adminMessage = error.message;
    state.adminError = true;
  }
  if (routeFromPath() === 'admin') renderRoute('admin');
}

async function loadAdminTraining() {
  const response = await fetch('/api/admin/training', {cache: 'no-store'});
  if (!response.ok) throw new Error('训练入口加载失败');
  state.adminTraining = await response.json();
}

async function loadAdminResources() {
  try {
    const response = await fetch('/api/admin/resources', {cache: 'no-store'});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '资料索引加载失败');
    state.adminResources = result;
  } catch (error) {
    state.adminMessage = error.message;
    state.adminError = true;
  }
  if (routeFromPath() === 'admin' && state.adminView === 'resources') renderRoute('admin');
}

async function adminRequest(path, body) {
  const response = await fetch(`/api/admin/${path}`, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': state.adminSession?.csrf || ''},
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) state.adminSession = null;
    throw new Error(result.error || `HTTP ${response.status}`);
  }
  return result;
}

function bindAdminEvents() {
  window.ContestReminders?.bindAdmin();
  document.querySelector('#diffRefresh')?.addEventListener('click', () => loadAdminDiffs());
  document.querySelector('#diffStatus')?.addEventListener('change', event => {
    state.adminDiffStatus = event.target.value;
    state.adminDiffPage = 1;
    state.adminDiffDecision = null;
    loadAdminDiffs();
  });
  document.querySelectorAll('[data-diff-page]').forEach(button => button.addEventListener('click', () => {
    state.adminDiffPage = Number(button.dataset.diffPage);
    state.adminDiffDecision = null;
    loadAdminDiffs();
  }));
  document.querySelector('[data-diff-cancel]')?.addEventListener('click', () => {
    state.adminDiffDecision = null;
    renderRoute('admin');
  });
  document.querySelectorAll('[data-diff-choice]').forEach(button => button.addEventListener('click', async () => {
    const diffId = Number(button.dataset.diffId);
    const choice = button.dataset.diffChoice;
    if (button.dataset.diffConfirm !== 'true') {
      state.adminDiffDecision = {id: diffId, choice};
      renderRoute('admin');
      return;
    }
    button.disabled = true;
    try {
      await adminRequest('resolve-result-diff', {diffId, choice});
      state.adminMessage = choice === 'a' ? '已保留 A，来源不变时不会重复提醒' : '已接受 B，合并结果及审核记录已保存';
      state.adminError = false;
      const response = await fetch('/api/site', {cache: 'no-store'});
      if (!response.ok) throw new Error('正式数据刷新失败');
      state.data = await response.json();
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
    }
    state.adminDiffDecision = null;
    if (state.adminSession?.authenticated) await loadAdminDiffs();
    else await loadAdminSession();
  }));
  const resourceForm = document.querySelector('#adminResource');
  const categoryRenameForm = document.querySelector('#adminResourceCategoryRename');
  const syncResourceFields = () => {
    if (!resourceForm) return;
    const kind = resourceForm.querySelector('[name="resourceType"]').value;
    state.adminResourceKind = kind;
    const pdf = resourceForm.querySelector('#resourcePdfField');
    const url = resourceForm.querySelector('#resourceUrlField');
    if (pdf) {
      pdf.hidden = kind !== 'pdf';
      const input = pdf.querySelector('input');
      if (input) input.required = kind === 'pdf';
    }
    if (url) {
      url.hidden = kind === 'pdf';
      url.querySelector('input').required = kind !== 'pdf';
    }
  };
  resourceForm?.querySelector('[name="resourceType"]')?.addEventListener('change', syncResourceFields);
  document.querySelectorAll('[data-resource-edit]').forEach(button => button.addEventListener('click', () => {
    const resource = state.adminResources?.items.find(item => item.id === Number(button.dataset.resourceEdit));
    if (!resource) return;
    state.adminResourceEdit = resource.id;
    state.adminResourceKind = resource.resourceType;
    state.adminResourceDelete = null;
    state.adminMessage = '';
    renderRoute('admin');
    document.querySelector('#adminResource')?.scrollIntoView({block: 'start'});
  }));
  document.querySelector('#adminCancelResourceEdit')?.addEventListener('click', () => {
    state.adminResourceEdit = null;
    state.adminResourceKind = 'pdf';
    renderRoute('admin');
  });
  document.querySelectorAll('[data-resource-delete-cancel]').forEach(button => button.addEventListener('click', () => {
    state.adminResourceDelete = null;
    renderRoute('admin');
  }));
  document.querySelectorAll('[data-resource-delete]').forEach(button => button.addEventListener('click', async () => {
    const resourceId = Number(button.dataset.resourceId);
    if (button.dataset.resourceDelete !== 'confirm') {
      state.adminResourceDelete = resourceId;
      renderRoute('admin');
      return;
    }
    button.closest('.account-actions').querySelectorAll('button').forEach(control => {control.disabled = true;});
    try {
      await adminRequest('resource-delete', {resourceId});
      state.adminResourceDelete = null;
      if (state.adminResourceEdit === resourceId) state.adminResourceEdit = null;
      state.adminMessage = '资料已删除';
      state.adminError = false;
      await Promise.all([loadAdminResources(), loadResources()]);
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
      renderRoute('admin');
    }
  }));
  categoryRenameForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const values = Object.fromEntries(new FormData(form));
    button.disabled = true;
    state.adminMessage = '';
    try {
      const result = await adminRequest('resource-category-rename', {oldName: values.oldName, newName: values.newName});
      if (state.resourceCategory === values.oldName) state.resourceCategory = values.newName.trim();
      state.adminMessage = `分类已重命名 · ${result.updated} 份资料`;
      state.adminError = false;
      await Promise.all([loadAdminResources(), loadResources()]);
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
      renderRoute('admin');
    }
  });
  resourceForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const editing = state.adminResources?.items.find(item => item.id === state.adminResourceEdit);
    const values = Object.fromEntries(new FormData(form));
    const kind = form.querySelector('[name="resourceType"]').value;
    button.disabled = true;
    state.adminMessage = '';
    try {
      const body = {
        ...(editing ? {resourceId: editing.id} : {}),
        title: values.title,
        resourceType: kind,
        category: values.category,
        difficulty: values.difficulty,
        description: values.description,
        tags: String(values.tags || '').split(/[,，\n]/).map(tag => tag.trim()).filter(Boolean),
        published: values.published === 'on',
      };
      if (kind === 'pdf') {
        body.pdfPath = values.pdfPath;
      } else {
        body.url = values.url;
      }
      const result = await adminRequest('resource', body);
      state.adminResourceEdit = null;
      state.adminResourceKind = 'pdf';
      state.adminMessage = `资料已保存 · #${result.resourceId}`;
      state.adminError = false;
      await Promise.all([loadAdminResources(), loadResources()]);
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
      button.disabled = false;
      let message = form.querySelector('.admin-message');
      if (!message) {
        message = document.createElement('div');
        form.prepend(message);
      }
      message.className = 'admin-message error';
      message.setAttribute('role', 'alert');
      message.textContent = error.message;
    }
  });
  document.querySelector('#adminRosterFilter')?.addEventListener('submit', event => {
    event.preventDefault();
    state.adminRosterQuery = new FormData(event.currentTarget).get('query') || '';
    renderRoute('admin');
  });
  document.querySelector('#adminRosterSchool')?.addEventListener('change', event => {
    state.adminRosterSchool = event.target.value;
    renderRoute('admin');
  });
  document.querySelectorAll('[data-roster-edit]').forEach(button => button.addEventListener('click', () => {
    state.adminRosterId = button.dataset.rosterEdit;
    state.adminMessage = '';
    renderRoute('admin');
    document.querySelector('#adminEditMembers')?.scrollIntoView({block: 'center'});
  }));
  document.querySelector('#adminCancelRosterEdit')?.addEventListener('click', () => {
    state.adminRosterId = null;
    renderRoute('admin');
  });
  document.querySelector('#adminAccountMember')?.addEventListener('change', event => {
    state.adminAccountMember = event.target.value;
    state.adminAccountDelete = null;
    renderRoute('admin');
  });
  document.querySelectorAll('[data-account-edit]').forEach(button => button.addEventListener('click', () => {
    state.adminAccountEdit = {memberId: Number(button.dataset.memberId), handle: button.dataset.handle};
    state.adminAccountDelete = null;
    state.adminMessage = '';
    renderRoute('admin');
    document.querySelector('#adminEditAccount')?.scrollIntoView({block: 'center'});
  }));
  document.querySelector('#adminCancelAccountEdit')?.addEventListener('click', () => {
    state.adminAccountEdit = null;
    renderRoute('admin');
  });
  document.querySelectorAll('[data-account-cancel-delete]').forEach(button => button.addEventListener('click', () => {
    state.adminAccountDelete = null;
    renderRoute('admin');
  }));
  document.querySelectorAll('[data-account-delete]').forEach(button => button.addEventListener('click', async () => {
    const account = {memberId: Number(button.dataset.memberId), handle: button.dataset.handle};
    if (button.dataset.accountDelete !== 'confirm') {
      state.adminAccountDelete = account;
      renderRoute('admin');
      return;
    }
    button.closest('.account-actions').querySelectorAll('button').forEach(control => {control.disabled = true;});
    try {
      await adminRequest('account-delete', account);
      state.adminAccountDelete = null;
      if (state.adminAccountEdit?.memberId === account.memberId && state.adminAccountEdit?.handle === account.handle) state.adminAccountEdit = null;
      state.adminMessage = '账号已删除';
      state.adminError = false;
      const response = await fetch('/api/site', {cache: 'no-store'});
      if (!response.ok) throw new Error('数据刷新失败');
      state.data = await response.json();
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
    }
    if (!state.adminSession) await loadAdminSession();
    else if (routeFromPath() === 'admin') renderRoute('admin');
  }));
  bindPendingEvents('admin');
  document.querySelectorAll('[data-pending-id]').forEach(button => button.addEventListener('click', () => {
    state.pendingId = button.dataset.pendingId;
    state.adminMessage = '';
    renderRoute('admin');
    document.querySelector('#adminConfirmMembers')?.scrollIntoView({block: 'start'});
  }));
  document.querySelectorAll('[data-admin-view]').forEach(button => button.addEventListener('click', () => {
    state.adminView = button.dataset.adminView;
    state.adminMessage = '';
    renderRoute('admin');
    if (state.adminView === 'reviews') loadAdminReviews();
    if (state.adminView === 'cpc') loadAdminCpcClaims();
    if (state.adminView === 'diffs') loadAdminDiffs();
    if (state.adminView === 'resources' && !state.adminResources) loadAdminResources();
  }));
  document.querySelector('#cpcClaimStatus')?.addEventListener('change', event => {
    state.adminCpcStatus = event.target.value;
    state.adminCpcDecision = null;
    renderRoute('admin');
  });
  document.querySelector('#cpcClaimsRefresh')?.addEventListener('click', () => {
    state.adminCpcDecision = null;
    loadAdminCpcClaims();
  });
  document.querySelector('[data-cpc-cancel]')?.addEventListener('click', () => {
    state.adminCpcDecision = null;
    renderRoute('admin');
  });
  document.querySelectorAll('[data-cpc-claim]').forEach(button => button.addEventListener('click', async () => {
    const decision = {id: button.dataset.cpcClaim, status: button.dataset.cpcStatus};
    if (button.dataset.cpcConfirm !== 'true') {
      state.adminCpcDecision = decision;
      renderRoute('admin');
      return;
    }
    button.closest('.review-actions').querySelectorAll('button').forEach(control => {control.disabled = true;});
    try {
      await adminRequest('review-cpc-claim', {claimId: decision.id, status: decision.status});
      state.adminMessage = `认证${cpcStatusLabel(decision.status)}，提交墙更新认证状态后生效`;
      state.adminError = false;
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
    }
    state.adminCpcDecision = null;
    if (state.adminSession?.authenticated) await loadAdminCpcClaims();
    else await loadAdminSession();
  }));
  for (const [selector, field] of [['#reviewKind', 'adminReviewKind'], ['#reviewStatus', 'adminReviewStatus'], ['#reviewSchool', 'adminReviewSchool']]) {
    document.querySelector(selector)?.addEventListener('change', event => {
      state[field] = event.target.value;
      state.adminReviewPage = 1;
      state.adminReviews = null;
      loadAdminReviews();
    });
  }
  document.querySelector('#reviewRefresh')?.addEventListener('click', () => loadAdminReviews());
  document.querySelectorAll('[data-review-page]').forEach(button => button.addEventListener('click', () => {
    state.adminReviewPage = Number(button.dataset.reviewPage);
    loadAdminReviews();
  }));
  document.querySelectorAll('[data-review-id]').forEach(button => button.addEventListener('click', async () => {
    const item = button.closest('.review-actions');
    item.querySelectorAll('button').forEach(control => { control.disabled = true; });
    try {
      const approve = button.dataset.approve === 'true';
      const account = button.dataset.reviewKind === 'account';
      const result = await adminRequest(account ? 'review-account-submission' : 'review-submission', {submissionId: Number(button.dataset.reviewId), approve});
      state.adminMessage = result.warning || (approve ? (account ? '已通过，账号及 Rating 已保存' : '已通过，成员及参赛关联已保存') : '已标记不通过，正式数据未修改');
      state.adminError = false;
      const response = await fetch('/api/site', {cache: 'no-store'});
      if (!response.ok) throw new Error('数据刷新失败');
      state.data = await response.json();
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
    }
    if (state.adminSession?.authenticated) await loadAdminReviews();
    else await loadAdminSession();
  }));
  const bindForm = (id, path, buildBody, success) => document.querySelector(id)?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    state.adminMessage = '';
    try {
      const values = Object.fromEntries(new FormData(form));
      const result = await adminRequest(path, buildBody(values));
      if (path === 'training') await loadAdminTraining();
      const successMessage = success(result);
      state.adminMessage = result.warning || successMessage;
      state.adminError = false;
      if (path === 'login') await loadAdminSession();
      else {
        const response = await fetch('/api/site', {cache: 'no-store'});
        if (!response.ok) throw new Error('数据刷新失败');
        state.data = await response.json();
      }
      if (routeFromPath() === 'admin') renderRoute('admin');
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
      button.disabled = false;
      let message = document.querySelector('.admin-message');
      if (!message) {
        message = document.createElement('div');
        form.before(message);
      }
      message.className = 'admin-message error';
      message.setAttribute('role', 'alert');
      message.textContent = error.message;
      if (!state.adminSession) await loadAdminSession();
    }
  });
  bindForm('#adminTraining', 'training', values => ({
    ...(state.adminTrainingEdit ? {id: state.adminTrainingEdit} : {}),
    title: values.title, kind: values.kind, url: values.url, description: values.description,
    cohort: values.cohort, sortOrder: Number(values.sortOrder || 0), published: values.published === 'on',
  }), () => { state.adminTrainingEdit = null; return '训练入口已保存'; });
  document.querySelectorAll('[data-training-edit]').forEach(button => button.addEventListener('click', () => {
    state.adminTrainingEdit = Number(button.dataset.trainingEdit);
    renderRoute('admin');
    document.querySelector('#adminTraining')?.scrollIntoView({block: 'center'});
  }));
  document.querySelector('#adminTrainingCancel')?.addEventListener('click', () => {
    state.adminTrainingEdit = null;
    renderRoute('admin');
  });
  bindForm('#adminLogin', 'login', values => values, () => '已登录');
  bindForm('#adminMember', 'member', values => ({...values, entryYear: values.entryYear ? Number(values.entryYear) : null,
    graduationYear: values.graduationYear ? Number(values.graduationYear) : null, allowSameName: values.allowSameName === 'on'}), result => `成员已保存 · #${result.memberId}`);
  bindForm('#adminAccount', 'account', values => ({memberId: adminMemberId(values.member), handle: values.handle}), () => '账号及 Rating 已保存');
  bindForm('#adminEditAccount', 'account-edit', values => ({memberId: Number(values.memberId), oldHandle: values.oldHandle, handle: values.handle}), () => {
    state.adminAccountEdit = null;
    return '账号已修改，Rating 已更新';
  });
  bindForm('#adminName', 'name', values => ({memberId: adminMemberId(values.member), displayName: values.displayName,
    aliases: values.aliases.split(/\n/).map(alias => alias.trim()).filter(Boolean)}), () => '姓名映射已保存');
  bindForm('#adminHonor', 'honor', values => ({...values, memberIds: [values.member1, values.member2, values.member3].filter(Boolean).map(adminMemberId)}), () => '参赛成绩已保存');
  bindForm('#adminConfirmMembers', 'confirm-members', values => ({honorId: values.honorId,
    ...(values.medal ? {medal: values.medal} : {}),
    members: [values.member1, values.member2, values.member3].filter(Boolean).map(adminRosterMember)}), () => '成员已确认，参赛成绩已保留');
  bindForm('#adminEditMembers', 'edit-members', values => ({honorId: values.honorId,
    ...(values.team !== undefined ? {team: values.team} : {}),
    ...(values.medal ? {medal: values.medal} : {}),
    members: [values.member1, values.member2, values.member3].filter(Boolean).map(adminRosterMember)}), () => {
    state.adminRosterId = null;
    return '队名和名单已修改，成员参赛记录和奖牌统计已更新';
  });
  const bindAction = (id, path, success) => document.querySelector(id)?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await adminRequest(path, {});
      state.adminMessage = result.warning || success(result);
      state.adminError = false;
      await loadAdminSession();
      const response = await fetch('/api/site', {cache: 'no-store'});
      if (!response.ok) throw new Error('数据刷新失败');
      state.data = await response.json();
    } catch (error) {
      state.adminMessage = error.message;
      state.adminError = true;
    }
    if (routeFromPath() === 'admin') renderRoute('admin');
  });
  bindAction('#adminLogout', 'logout', () => '已退出登录');
  bindAction('#adminRefreshRatings', 'refresh-ratings', result => `已更新 ${result.updated} 个账号的 Rating`);
}

const trainingKinds = [
  ['video', '讲课视频', '从队伍的讲课录像开始，学习算法与解题方法。', '观看视频'],
  ['contest', '历史比赛与选拔赛', '回看历年省赛选拔赛、校赛与院赛的题目和榜单，按场次练习、补题。', '题目与榜单'],
  ['team', 'Hydro 团队', '进入我们的 Hydro 团队，跟进题单、作业与训练安排。', '进入团队'],
  ['oj', 'Online Judge', '进入队伍的 OJ，动手做题，把学过的算法练熟。', '进入 OJ'],
];

function trainingEntries(items, action, showCohort = true) {
  return items.map(item => `<article class="training-entry"><div>${showCohort && item.cohort ? `<span class="eyebrow">${escapeHtml(item.cohort)}</span>` : ''}<h3>${escapeHtml(item.title)}</h3>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}</div><a class="admin-button secondary" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${action} ↗</a></article>`).join('');
}

function trainingContestGroups(items, action) {
  const groups = new Map();
  items.forEach(item => {
    const label = item.cohort || '其他历史比赛';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  });
  return Array.from(groups, ([label, entries]) => `<div class="training-contest-group"><h3 class="training-group-title">${escapeHtml(label)}</h3><div class="training-contest-entries">${trainingEntries(entries, action, false)}</div></div>`).join('');
}

function trainingPage(data) {
  const links = data.trainingLinks || [];
  return `<div class="page-shell training-portal"><div class="page-heading"><div><span class="eyebrow">Training</span><h1>去训练</h1><p>看讲课、练比赛、加入团队，在 OJ 上开始做题。</p></div><a href="/contests" data-route="contests">Contests ↗</a></div>
    <nav class="training-shortcuts" aria-label="训练入口">${trainingKinds.map(([kind, title]) => `<a href="#training-${kind}">${title}</a>`).join('')}</nav>
    <div class="training-sections">${trainingKinds.map(([kind, title, description, action], index) => {
      const items = links.filter(item => item.kind === kind);
      return `<section id="training-${kind}" class="training-section"><div class="training-section-heading"><span class="training-number">0${index + 1}</span><div><h2>${title}</h2><p>${description}</p></div></div>
        <div class="training-entry-list">${(kind === 'contest' ? trainingContestGroups(items, action) : trainingEntries(items, action)) || `<p class="training-empty">${kind === 'contest' ? '历届比赛入口整理中，后续会在这里更新。' : kind === 'team' ? '各届团队入口整理中，后续会在这里更新。' : '入口整理中。'}</p>`}</div></section>`;
    }).join('')}</div></div>`;
}

function adminTrainingPage() {
  const items = state.adminTraining?.items || [];
  const selected = items.find(item => item.id === state.adminTrainingEdit);
  return `<form id="adminTraining" class="admin-form"><h2>${selected ? '修改训练入口' : '添加训练入口'}</h2><div class="admin-fields">
    <label>名称<input name="title" required maxlength="200" value="${escapeHtml(selected?.title || '')}"></label>
    <label>栏目<select name="kind">${trainingKinds.map(([kind, title]) => `<option value="${kind}" ${selected?.kind === kind ? 'selected' : ''}>${title}</option>`).join('')}</select></label>
    <label class="wide">链接<input name="url" type="url" required maxlength="1500" value="${escapeHtml(selected?.url || '')}"></label>
    <label>年份 / 届别<input name="cohort" maxlength="100" placeholder="例如：2025 级、第 20 届" value="${escapeHtml(selected?.cohort || '')}"></label>
    <label>排序<input name="sortOrder" type="number" min="-10000" max="10000" value="${selected?.sortOrder || 0}"><small>数字越小越靠前</small></label>
    <label class="wide">简介<textarea name="description" rows="3" maxlength="2000">${escapeHtml(selected?.description || '')}</textarea></label>
    <label class="admin-checkbox wide"><input name="published" type="checkbox" ${selected?.published === false ? '' : 'checked'}>在 Training 页面显示</label>
    </div><button class="admin-button">保存入口</button>${selected ? '<button id="adminTrainingCancel" type="button" class="admin-button secondary">取消</button>' : ''}</form>
    <section class="admin-recent"><h2>训练入口</h2><p class="contest-caption">需要移除入口时，点击修改并取消勾选显示；以后可以重新公开。</p><div class="data-table-wrap"><table class="data-table"><thead><tr><th>名称</th><th>栏目</th><th>届别</th><th>状态</th><th>操作</th></tr></thead><tbody>${items.map(item => `<tr><td>${escapeHtml(item.title)}</td><td>${trainingKinds.find(([kind]) => kind === item.kind)?.[1] || ''}</td><td>${escapeHtml(item.cohort || '—')}</td><td>${item.published ? '公开' : '隐藏'}</td><td><button type="button" class="admin-button secondary" data-training-edit="${item.id}">修改</button></td></tr>`).join('') || '<tr><td colspan="5" class="table-empty">暂无训练入口</td></tr>'}</tbody></table></div></section>`;
}

function bindPageEvents(route) {
  if (route === "home") {
    document.querySelectorAll('[data-chart-mode]').forEach((button) => button.addEventListener('click', () => {
      state.medalChartMode = button.dataset.chartMode;
      renderRoute('home');
    }));
  }
  if (route === "honor") {
    document.querySelectorAll("[data-year]").forEach((button) => button.addEventListener("click", () => {
      state.honorYear = button.dataset.year;
      renderRoute("honor");
    }));
    document.querySelector("#honorMedal")?.addEventListener("change", (event) => {
      state.honorMedal = event.target.value;
      renderRoute("honor");
    });
    bindSearchInput('#honorQuery', 'honorQuery', 'honor');
  }
  if (route === "rating") {
    bindGuestAccountEvents();
    document.querySelector("#memberStatus")?.addEventListener("change", (event) => {
      state.memberStatus = event.target.value;
      renderRoute("rating");
    });
    document.querySelector("#memberSort")?.addEventListener("change", (event) => {
      state.memberSort = event.target.value;
      renderRoute("rating");
    });
    ['memberYearFrom', 'memberYearTo'].forEach(key => {
      document.querySelector(`#${key}`)?.addEventListener('change', event => {
        state[key] = event.target.value;
        renderRoute('rating');
      });
    });
    bindSearchInput('#memberQuery', 'memberQuery', 'rating');
  }
  if (route === "resources") bindResourceEvents();
  if (route === "contests") window.ContestReminders?.bind();
  if (['performance', 'elo'].includes(route)) bindAnalyticsEvents(route);
}

function renderRoute(route) {
  if (!state.data) return;
  const renderers = { home: homePage, honor: honorPage, rating: ratingPage, performance: () => performancePage(), elo: () => eloPage(), training: trainingPage, contests: () => window.ContestReminders.page(), resources: resourcesPage, photos: () => '<div class="page-shell" id="photosRoot"></div>', admin: adminPage, pending: pendingPage };
  app.innerHTML = renderers[route](state.data);
  document.title = `${route === "home" ? "DLUT CPC" : `${route[0].toUpperCase()}${route.slice(1)} · DLUT CPC`}`;
  bindPageEvents(route);
  if (route === 'admin') bindAdminEvents();
  if (route === 'photos') window.competitionPhotos?.mount(document.querySelector('#photosRoot'));
  if (route === 'admin' && state.adminSession?.authenticated && state.adminView === 'photos') window.competitionPhotos?.mountAdmin(document.querySelector('#adminPhotosRoot'), state.adminSession.csrf);
  if (route === 'pending') {
    bindPendingEvents('pending');
    bindGuestRosterEvents();
  }
  document.querySelector('#memberSchool')?.addEventListener('change', event => {
    state.memberSchool = event.target.value;
    renderRoute('rating');
  });
  document.querySelector('#honorSchool')?.addEventListener('change', event => {
    state.honorSchool = event.target.value;
    renderRoute('honor');
  });
  const footerStart = document.querySelector('#footerStartYear');
  if (footerStart) footerStart.textContent = String(state.data.meta.firstYear || '2020');
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-route]");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.dataset.route);
});

navToggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", String(open));
});

window.addEventListener("popstate", () => navigate(routeFromPath(), false));
document.querySelector("#footerYear").textContent = String(new Date().getFullYear());

fetch("/api/site", { cache: "no-store" })
  .then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then((data) => {
    state.data = data;
    navigate(routeFromPath(), false);
  })
  .catch((error) => {
    app.innerHTML = `<div class="page-shell"><div class="empty-state">数据加载失败：${escapeHtml(error.message)}</div></div>`;
  });
