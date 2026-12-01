/* Public recommendations and admin editing share the existing site's session. */
window.ContestReminders = (() => {
  const model = {items: null, platforms: {}, error: '', loading: false, query: '', platform: 'all', view: 'active',
    adminItems: null, editing: null, adminError: '', adminGeneration: 0, timer: null};
  const labels = {upcoming: '即将开赛', ongoing: '进行中', unscheduled: '时间待定', ended: '已结束',
    started: '已开赛', cancelled: '已取消', directory: '赛事入口'};
  const e = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  const date = value => value ? new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    .format(new Date(value)) : '时间待定';
  const status = (item, now = Date.now()) => {
    if (item.entryType === 'directory') return 'directory';
    if (item.cancelled) return 'cancelled';
    if (!item.startAt) return 'unscheduled';
    if (now < Date.parse(item.startAt)) return 'upcoming';
    if (!item.endAt) return 'started';
    return now < Date.parse(item.endAt) ? 'ongoing' : 'ended';
  };
  const countdown = item => {
    const value = status(item);
    if (value !== 'upcoming') return labels[value];
    const minutes = Math.max(1, Math.ceil((Date.parse(item.startAt) - Date.now()) / 60000));
    if (minutes >= 1440) return `还有 ${Math.floor(minutes / 1440)} 天 ${Math.floor(minutes % 1440 / 60)} 小时`;
    return minutes >= 60 ? `还有 ${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟` : `还有 ${minutes} 分钟`;
  };
  const scheduled = item => item.entryType !== 'directory' && (item.startAt || item.registrationDeadline);
  const inputTime = value => value ? new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16) : '';

  function card(item) {
    const current = status(item);
    return `<article class="contest-card ${current}"><div class="contest-card-top"><span class="contest-platform">${e(model.platforms[item.platform] || item.platform)}</span>
      <span class="contest-status">${e(labels[current])}</span>${item.pinned ? '<span class="contest-pin">推荐置顶</span>' : ''}</div>
      <h2><a href="${e(item.url)}" target="_blank" rel="noopener noreferrer">${e(item.title)} <span aria-hidden="true">↗</span></a></h2>
      ${item.entryType === 'directory' ? '' : `<div class="contest-schedule"><strong>${e(countdown(item))}</strong><span>开赛：${date(item.startAt)}</span>
      ${item.endAt ? `<span>结束：${date(item.endAt)}</span>` : ''}
      ${item.registrationDeadline ? `<span class="contest-deadline">报名截止：${date(item.registrationDeadline)}${Date.parse(item.registrationDeadline) <= Date.now() ? '（已截止）' : ''}</span>` : ''}</div>`}
      ${item.recommendation ? `<p class="contest-recommendation">${e(item.recommendation)}</p>` : ''}
      <div class="contest-card-actions"><a class="admin-button" href="${e(item.url)}" target="_blank" rel="noopener noreferrer">${item.entryType === 'directory' ? '查看比赛目录' : '前往比赛'} ↗</a>
      ${scheduled(item) ? `<a class="admin-button secondary" href="/api/contests/${item.id}/calendar.ics">${item.cancelled ? '下载取消通知' : '添加到日历'}</a>` : ''}</div></article>`;
  }

  function filteredItems() {
    const query = model.query.trim().toLocaleLowerCase();
    return (model.items || []).filter(item => {
      const current = status(item);
      const inView = model.view === 'all' || (model.view === 'active' ? ['upcoming', 'ongoing', 'unscheduled'].includes(current)
        : model.view === 'history' ? ['ended', 'started', 'cancelled'].includes(current) : current === model.view);
      return inView && (model.platform === 'all' || item.platform === model.platform)
        && (!query || [item.title, item.recommendation, item.url, model.platforms[item.platform]].join(' ').toLocaleLowerCase().includes(query));
    }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (model.view === 'history'
      ? (b.startAt || '').localeCompare(a.startAt || '') : (a.startAt || '9999').localeCompare(b.startAt || '9999')) || a.id - b.id);
  }

  function list() {
    if (!model.items) return `<div class="empty-state">${model.error ? e(model.error) : '正在加载比赛推荐…'}</div>`;
    const items = filteredItems();
    return items.map(card).join('') || '<div class="empty-state">当前筛选下没有比赛。可以切换栏目或清空筛选。</div>';
  }

  function page() {
    return `<div class="page-shell contests-page"><div class="page-heading"><div><span class="eyebrow">Contest Picks</span><h1>Contests</h1>
      <p>收集值得参加的比赛，留一点时间给下一场挑战。</p></div><a href="/admin" data-route="admin" class="contest-manage">管理推荐 ↗</a></div>
      <section class="contest-calendar"><div><strong>把赛程放进日历</strong><p>开赛与报名截止前 30 分钟提醒。订阅可跟随赛程更新，实际提醒和刷新频率由日历应用决定；下载导入是当前快照。</p></div>
      <div class="contest-card-actions"><a class="admin-button" href="/api/contests/calendar.ics">下载全部赛程</a><button id="contestSubscribe" type="button" class="admin-button secondary">复制订阅地址</button></div>
      <label id="contestSubscription" hidden>在日历应用中选择“添加订阅日历”，粘贴此地址<input readonly aria-label="日历订阅地址" value="${e(location.origin)}/api/contests/calendar.ics"></label>
      <p class="contest-caption">仅导出已公布时间的比赛；时间变更、报名条件以比赛原页为准。</p><span id="contestCopyStatus" role="status"></span></section>
      <div class="contest-view-tabs" role="group" aria-label="比赛栏目">${[['active', '近期推荐'], ['directory', '赛事入口'], ['history', '往期 / 已取消'], ['all', '全部']]
        .map(([key, title]) => `<button type="button" data-contest-view="${key}" aria-pressed="${key === model.view}">${title}</button>`).join('')}</div>
      <div class="filters"><label class="filter-group grow"><span>搜索比赛</span><input id="contestQuery" type="search" placeholder="名称、平台或推荐语" value="${e(model.query)}"></label>
      <label class="filter-group"><span>比赛平台</span><select id="contestPlatform"><option value="all">全部平台</option>${Object.entries(model.platforms).map(([key, title]) => `<option value="${e(key)}" ${key === model.platform ? 'selected' : ''}>${e(title)}</option>`).join('')}</select></label>
      <button class="admin-button secondary" id="contestRefresh" type="button">刷新</button></div>
      <p class="contest-caption">所有时间均为北京时间（UTC+8） · <span id="contestCount">${filteredItems().length}</span> 条推荐</p>
      <div id="contestLoadStatus" role="status">${e(model.error)}</div><div id="contestList" class="contest-grid">${list()}</div></div>`;
  }

  function draw() {
    const target = document.querySelector('#contestList');
    if (!target) return;
    target.innerHTML = list();
    document.querySelector('#contestCount').textContent = String(filteredItems().length);
    document.querySelector('#contestLoadStatus').textContent = model.error;
    document.querySelectorAll('[data-contest-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.contestView === model.view)));
  }

  async function load() {
    if (model.loading) return;
    model.loading = true;
    const first = !model.items;
    try {
      const response = await fetch('/api/contests', {cache: 'no-store'});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '比赛推荐加载失败');
      model.items = result.items; model.platforms = result.platforms; model.error = '';
    } catch (error) { model.error = `加载失败：${error.message}${model.items ? '，保留上次内容。' : '，请点击刷新重试。'}`; }
    finally { model.loading = false; }
    if (routeFromPath() === 'contests') first ? renderRoute('contests') : draw();
  }

  function bind() {
    document.querySelector('.contest-manage')?.addEventListener('click', () => {state.adminView = 'contests';});
    document.querySelectorAll('[data-contest-view]').forEach(button => button.addEventListener('click', () => {model.view = button.dataset.contestView; draw();}));
    // Update only the list, preserving focus and Chinese IME composition in the search field.
    const input = document.querySelector('#contestQuery');
    let composing = false;
    const search = () => {model.query = input.value; draw();};
    input.addEventListener('compositionstart', () => {composing = true;});
    input.addEventListener('compositionend', () => {composing = false; search();});
    input.addEventListener('input', event => {if (!composing && !event.isComposing) search();});
    document.querySelector('#contestPlatform').addEventListener('change', event => {model.platform = event.target.value; draw();});
    document.querySelector('#contestRefresh').addEventListener('click', load);
    document.querySelector('#contestSubscribe').addEventListener('click', async () => {
      document.querySelector('#contestSubscription').hidden = false;
      const target = document.querySelector('#contestCopyStatus');
      try {await navigator.clipboard.writeText(`${location.origin}/api/contests/calendar.ics`); target.textContent = '已复制，请到日历应用中添加订阅。';}
      catch {target.textContent = '请从上方输入框复制订阅地址。';}
    });
    clearInterval(model.timer);
    model.timer = setInterval(() => {
      if (routeFromPath() !== 'contests') {clearInterval(model.timer); return;}
      load();
    }, 60000);
  }

  async function loadAdmin() {
    const generation = ++model.adminGeneration;
    const response = await fetch('/api/admin/contests', {cache: 'no-store'});
    const result = await response.json();
    if (generation !== model.adminGeneration || !state.adminSession?.authenticated) return;
    if (!response.ok) throw new Error(result.error || '比赛管理加载失败');
    model.adminItems = result.items; model.platforms = result.platforms;
  }

  function resetAdmin() {++model.adminGeneration; model.adminItems = null; model.editing = null; model.adminError = '';}

  function adminPage() {
    const items = model.adminItems || [];
    const selected = items.find(item => item.id === model.editing);
    const field = (name, label) => `<label>${label}<input name="${name}" type="datetime-local" value="${inputTime(selected?.[name])}"></label>`;
    return `<section class="contest-admin"><p class="contest-caption">添加你收集到的比赛链接；平台按域名自动识别。具体比赛可留空赛程，待确认后补上。<a href="/contests" data-route="contests">查看公开页面 ↗</a></p>
      <div id="contestAdminError" class="admin-message error" role="alert" ${model.adminError ? '' : 'hidden'}>${e(model.adminError)}</div>
      <form id="adminContest" class="admin-form"><h2>${selected ? '修改比赛推荐' : '添加比赛推荐'}</h2><div class="admin-fields">
      <label>比赛名称<input name="title" required maxlength="200" value="${e(selected?.title)}"></label>
      <label>条目类型<select name="entryType"><option value="contest">具体比赛</option><option value="directory" ${selected?.entryType === 'directory' ? 'selected' : ''}>赛事目录 / 发现入口</option></select></label>
      <label class="wide">比赛链接<input name="url" type="url" required maxlength="1500" placeholder="https://…" value="${e(selected?.url)}"></label>
      ${field('startAt', '开赛时间（北京时间）')}${field('endAt', '结束时间（北京时间）')}${field('registrationDeadline', '报名截止（北京时间）')}
      <label class="wide">推荐理由 / 参赛说明<textarea name="recommendation" rows="4" maxlength="2000" placeholder="适合谁参加、难度、报名要求…">${e(selected?.recommendation)}</textarea></label>
      <label class="admin-checkbox"><input name="published" type="checkbox" ${selected?.published === false ? '' : 'checked'}>公开展示</label>
      <label class="admin-checkbox"><input name="pinned" type="checkbox" ${selected?.pinned ? 'checked' : ''}>推荐置顶</label>
      <label class="admin-checkbox"><input name="cancelled" type="checkbox" ${selected?.cancelled ? 'checked' : ''}>比赛已取消</label>
      </div><p class="contest-caption">目录入口请留空时间。取消公开可隐藏条目，之后可重新公开；取消比赛会在日历中标记取消。</p>
      <button class="admin-button" ${model.adminItems ? '' : 'disabled'}>保存推荐</button>${selected ? '<button id="contestEditCancel" class="admin-button secondary" type="button">取消编辑</button>' : ''}</form>
      <section class="admin-recent"><h2>已收录推荐 · ${items.length}</h2><div class="data-table-wrap"><table class="data-table"><thead><tr><th>比赛</th><th>平台</th><th>开赛时间</th><th>状态</th><th>操作</th></tr></thead><tbody>
      ${items.map(item => `<tr><td>${e(item.title)}${item.pinned ? '<small>推荐置顶</small>' : ''}</td><td>${e(model.platforms[item.platform])}</td><td>${item.entryType === 'directory' ? '—' : date(item.startAt)}</td><td>${item.published ? '公开' : '隐藏'} · ${labels[status(item)]}</td><td><button type="button" class="admin-button secondary" data-contest-edit="${item.id}">修改</button></td></tr>`).join('') || `<tr><td colspan="5">${model.adminItems ? '暂无推荐' : '正在加载比赛推荐…'}</td></tr>`}
      </tbody></table></div></section></section>`;
  }

  function bindAdmin() {
    document.querySelectorAll('[data-contest-edit]').forEach(button => button.addEventListener('click', () => {
      model.editing = Number(button.dataset.contestEdit); model.adminError = ''; renderRoute('admin');
      document.querySelector('#adminContest').scrollIntoView({block: 'start'});
    }));
    document.querySelector('#contestEditCancel')?.addEventListener('click', () => {model.editing = null; model.adminError = ''; renderRoute('admin');});
    document.querySelector('#adminContest')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button'); button.disabled = true;
      const values = Object.fromEntries(new FormData(form));
      const selected = (model.adminItems || []).find(item => item.id === model.editing);
      const payload = {...values, published: values.published === 'on', pinned: values.pinned === 'on', cancelled: values.cancelled === 'on',
        ...(selected ? {id: selected.id, version: selected.version} : {})};
      try {
        await adminRequest('contest', payload);
        await loadAdmin(); model.editing = null; model.adminError = '';
        state.adminMessage = '比赛推荐已保存'; state.adminError = false;
        await load();
        if (routeFromPath() === 'admin') renderRoute('admin');
      } catch (error) {
        model.adminError = error.message;
        const notice = document.querySelector('#contestAdminError');
        if (notice) {notice.hidden = false; notice.textContent = error.message;}
        button.disabled = false;
      }
    });
  }
  return {page, bind, load, adminPage, bindAdmin, loadAdmin, resetAdmin};
})();
