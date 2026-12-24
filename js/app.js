/* ============================================================
   Little Days · 电子手账
   第 0 步：页面布局 —— 画布缩放、手机侧边栏、占位按钮提示
   ============================================================ */

/* ---------- 1. 常量与 DOM 引用 ----------
   纸张尺寸不再固定：每本手账可以选 A4、A5、正方形、手机壁纸等，也可以横过来。
   PAGE_W / PAGE_H 是“当前这本手账”的纸面尺寸，切换手账时由 applyPageSize() 更新。 */
let PAGE_W = 794;   // 当前纸张逻辑宽度（默认 A4 在 96dpi 下的像素）
let PAGE_H = 1123;  // 当前纸张逻辑高度

// 10 种内置纸张尺寸（竖版尺寸；选“横版”时宽高互换）
const PAGE_SIZES = {
  a4:       { label: 'A4',       w: 794, h: 1123, note: '210 × 297 mm' },
  a5:       { label: 'A5',       w: 559, h: 794,  note: '148 × 210 mm' },
  b5:       { label: 'B5',       w: 665, h: 945,  note: '176 × 250 mm' },
  letter:   { label: 'Letter',   w: 816, h: 1056, note: '8.5 × 11 in' },
  square:   { label: '正方形',   w: 900, h: 900,  note: '1 : 1' },
  social:   { label: '3:4 图文', w: 900, h: 1200, note: '3 : 4' },
  phone:    { label: '手机壁纸', w: 720, h: 1280, note: '9 : 16' },
  postcard: { label: '明信片',   w: 576, h: 864,  note: '4 × 6 in' },
  polaroid: { label: '拍立得',   w: 600, h: 720,  note: '5 : 6' },
  bookmark: { label: '书签',     w: 300, h: 900,  note: '1 : 3' },
};

const $ = (sel) => document.querySelector(sel);
const viewport  = $('#canvasViewport'); // 可滚动的桌面
const frame     = $('#pageFrame');      // 占位框，尺寸 = 缩放后的纸张
const page      = $('#journalPage');    // 真正的手账纸（逻辑尺寸 PAGE_W × PAGE_H）
const zoomLabel = $('#zoomLabel');

/* 界面用的宋体有三万多字，仍会缺极少数生僻字。手账名、昵称、贴纸名这类用户自己写的文字里
   只要有一个字宋体没有，就整段换成系统黑体（.sys-font），不让一段里混着两种字形。 */
let ldRanges = null;      // 宋体覆盖的字符范围，css/ld-fonts-more.css 读进来之后才有
const isHan = (cp) => (cp >= 0x2E80 && cp < 0xFFF0) || (cp >= 0x20000 && cp < 0x40000);
function fitUserFont(el) {
  const text = el.value ?? el.textContent;
  el.classList.toggle('sys-font', !!ldRanges && Array.from(text).some((ch) => {
    const cp = ch.codePointAt(0);
    return isHan(cp) && !ldRanges.some(([a, b]) => cp >= a && cp <= b);
  }));
}
function setUserText(el, text) { el.textContent = text; fitUserFont(el); }
document.addEventListener('input', (e) => { if (e.target.matches?.('input.user-text')) fitUserFont(e.target); });

// 手机布局：竖屏窄于 820px，或者横过来的手机（很矮）。css/style.css 里用的是同一个条件
const PHONE_MQ = window.matchMedia('(max-width: 820px), (max-height: 520px)');
const isNarrow = () => PHONE_MQ.matches;

/* ---------- 2. 画布缩放 ----------
   纸张内部永远用逻辑像素排版，外面用 CSS transform 缩放。
   zoom = 'fit' 时自动适应窗口；也可以手动放大缩小（底部按钮，或按住 Ctrl/⌘ 滚动滚轮）。 */
let scale = 1;
let zoom = 'fit';
let appReady = false;   // 整个脚本加载完才设为 true
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 3;
const FIT_MAX = 2;        // “适应窗口”最多放大到 2 倍（小纸张也能铺满右页）

function fitScale() {
  const style = getComputedStyle(viewport);
  const availW = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const availH = viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  // 手机上打开属性面板时，露出来的纸面只有上半屏：按宽度放大，方便对着选中的元素调整
  if (isNarrow() && document.body.classList.contains('slip-open')) return clampNum(availW / PAGE_W, ZOOM_MIN, FIT_MAX);
  return clampNum(Math.min(availW / PAGE_W, availH / PAGE_H), ZOOM_MIN, FIT_MAX);
}

function fitPage() {
  scale = zoom === 'fit' ? fitScale() : zoom;
  page.style.width = `${PAGE_W}px`;
  page.style.height = `${PAGE_H}px`;
  page.style.transform = `scale(${scale})`;
  // 选中框的拖柄、浮动工具条在纸面里会跟着一起缩放，用 --inv 抵消，让它们在屏幕上始终一样大
  page.style.setProperty('--inv', String(1 / scale));
  frame.style.width  = `${PAGE_W * scale}px`;
  frame.style.height = `${PAGE_H * scale}px`;
  zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  // 纸比右页小（横版、书签这类）时，给纸加一圈影子，看得出纸边在哪里
  page.classList.toggle('is-loose', viewport.clientWidth - PAGE_W * scale > 6 || viewport.clientHeight - PAGE_H * scale > 6);
  if (appReady) positionToolbar();   // 页面还在加载时不定位工具条（那时选中状态还不存在）
}

function setZoom(next, anchor) {
  const old = scale;
  zoom = next === 'fit' ? 'fit' : Math.round(clampNum(next, ZOOM_MIN, ZOOM_MAX) * 100) / 100;
  // 以鼠标位置为中心缩放：缩放后把滚动条挪一下，鼠标下面的内容不跑掉
  const r = viewport.getBoundingClientRect();
  const ax = anchor ? anchor.x - r.left : viewport.clientWidth / 2;
  const ay = anchor ? anchor.y - r.top : viewport.clientHeight / 2;
  const px = (viewport.scrollLeft + ax) / old;
  const py = (viewport.scrollTop + ay) / old;
  fitPage();
  if (zoom !== 'fit') {
    viewport.scrollLeft = px * scale - ax;
    viewport.scrollTop = py * scale - ay;
  }
}
const clampNum = (v, min, max) => Math.max(min, Math.min(max, v));

$('#zoomIn').addEventListener('click', () => setZoom(scale * 1.2));
$('#zoomOut').addEventListener('click', () => setZoom(scale / 1.2));
$('#zoomFit').addEventListener('click', () => setZoom('fit'));
zoomLabel.addEventListener('click', () => setZoom(1));
viewport.addEventListener('wheel', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;          // 普通滚轮还是滚动页面
  e.preventDefault();
  setZoom(scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), { x: e.clientX, y: e.clientY });
}, { passive: false });

// 窗口大小或侧边栏变化时都会重新计算
new ResizeObserver(fitPage).observe(viewport);
fitPage();

/* ---------- 3. 左页在手机上的样子：半屏面板 ----------
   电脑上左页一直都在；手机上默认收起，点底栏的索引从下面升起半屏，上半屏仍然看得见纸。
   给 body 加 sidebar-open 类时升起；点纸面、点面板上缘的横条、再点一次索引都会收起。 */
const closeBtn = $('#sidebarClose');

function setSidebar(open) {
  document.body.classList.toggle('sidebar-open', open);
  document.querySelectorAll('#sideTabs [data-tab]').forEach((b) =>
    b.setAttribute('aria-expanded', String(open && b.getAttribute('aria-selected') === 'true')));
  syncSlip();
}
// 用户自己收起面板：是想看整页，所以先取消选中，不让刚贴上那张的属性面板接着弹出来
function dismissSidebar() {
  if (isNarrow() && document.body.classList.contains('sidebar-open')) select(null);
  setSidebar(false);
}
closeBtn.addEventListener('click', dismissSidebar);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') dismissSidebar();
});

/* 属性面板什么时候打开：选中了元素就打开；手机上半屏面板开着时先不打开，免得两块叠在一起。
   手机上打开它会让纸面变大，所以手指还按着的时候先不动，松手后再打开，拖动才不会跑偏。 */
let pointerHeld = false;
for (const [type, held] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) {
  window.addEventListener(type, () => { pointerHeld = held; if (!held) setTimeout(syncSlip, 0); }, true);
}
function syncSlip() {
  if (pointerHeld && isNarrow()) return;
  const cls = document.body.classList;
  const open = cls.contains('has-selection') && !(isNarrow() && cls.contains('sidebar-open'));
  if (cls.contains('slip-open') === open) return;
  cls.toggle('slip-open', open);
  if (isNarrow()) requestAnimationFrame(() => { fitPage(); if (open) revealSelected(); });
}
// 把选中的元素滚到露出来的那块纸面中间
function revealSelected() {
  const node = $('#textEditor') || document.querySelector('#elementLayer .el.is-selected');
  if (!node) return;
  const a = node.getBoundingClientRect(), b = viewport.getBoundingClientRect();
  viewport.scrollTop += a.top + a.height / 2 - (b.top + b.height / 2);
  viewport.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
}

/* ---------- 4. 轻提示 toast ---------- */
const toastEl = $('#toast');
let toastTimer;
function toast(msg) {
  setUserText(toastEl, msg);
  toastEl.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, 1800);
}

/* ---------- 5. 主题 ----------
   按需求去掉了夜间模式，页面固定为浅色。
   清理掉旧版本记住的主题设置，避免残留的 dark 类影响样式。 */
document.documentElement.classList.remove('dark');
try { localStorage.removeItem('littledays.theme'); } catch (e) { /* 忽略 */ }

/* ============================================================
   第 1 步：手账管理 —— 新建、改标题、删除、切换
   ============================================================ */

/* ---------- 6. 数据存储（localStorage） ----------
   整个应用的数据是一个对象，存成一条 JSON：
   {
     version: 1,
     currentId: '当前打开的手账 id',
     journals: [
       { id, title, createdAt, updatedAt, elements: [] }   // elements 留给文字块和贴纸
     ]
   }
   读写都包在 try/catch 里：隐私模式或存储满了也不会让页面崩掉。 */
const STORE_KEY = 'littledays.v1';
const DEFAULT_TITLE = 'Untitled day';
const NEW_PAPER = 'sheet';

const Store = {
  load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && Array.isArray(parsed.journals) ? parsed : null;
    } catch (e) {
      return null;
    }
  },
  save(value) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(value));
      return true;
    } catch (e) {
      toast('保存失败：浏览器存储空间可能已满');
      return false;
    }
  },
};

// 生成不重复的 id：时间戳 + 随机串
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function createJournal(title = DEFAULT_TITLE) {
  const now = Date.now();
  return {
    id: uid(), title, createdAt: now, updatedAt: now, elements: [], mood: null, weather: 'sunny',
    // 新手账沿用上一次选的纸张尺寸和方向
    page: { ...(data?.settings?.lastPage || { size: 'a4', landscape: false }) },
    // 只有新建的手账默认用棉浆纸；以前的手账没有写 background 的，仍然是横线本（DEFAULT_BG）
    background: { type: 'preset', preset: NEW_PAPER },
  };
}

/* ---------- 7. 启动时读取数据 ----------
   第一次打开（或数据损坏）时，自动建一本示例手账。 */
let data = Store.load();
if (!data || data.journals.length === 0) {
  const first = createJournal('My first page');
  data = { version: 1, currentId: first.id, journals: [first] };
  Store.save(data);
}
// 补齐旧数据里可能缺失的字段，后面的代码就不用处处判断
const startTime = Date.now();
data.journals.forEach((j) => {
  j.id ||= uid();
  j.title = typeof j.title === 'string' && j.title.trim() ? j.title : DEFAULT_TITLE;
  j.createdAt ||= startTime;
  j.updatedAt ||= j.createdAt;
  if (!Array.isArray(j.elements)) j.elements = [];
  if (j.mood === undefined) j.mood = null;          // 第 6 步：心情打卡
  if (j.weather === undefined) j.weather = 'sunny'; // 第 6 步：印章用的天气
  if (!j.page || !PAGE_SIZES[j.page.size]) j.page = { size: 'a4', landscape: false };   // 纸张尺寸
  // 上次没写完就关掉页面留下的空文字块，启动时清理掉
  j.elements = j.elements.filter((e) => !(e.type === 'text' && !String(e.text || '').trim()));
});
// currentId 指向的手账不存在时（比如数据被手动改过），退回到最新的一本
if (!data.journals.some((j) => j.id === data.currentId)) {
  data.currentId = sortedJournals()[0].id;
}

function current() {
  return data.journals.find((j) => j.id === data.currentId);
}
function sortedJournals() {
  return [...data.journals].sort((a, b) => b.createdAt - a.createdAt); // 新的在上
}
// 修改了某本手账后调用：更新时间戳、记录撤销历史（第 4 步）、写入 localStorage
// opts.group：同一组连续操作（比如一次打字、拖一次滑块）合并成一步撤销
function commit(journal = current(), opts = {}) {
  journal.updatedAt = Date.now();
  recordHistory(journal, opts.group);
  Store.save(data);
}

/* ---------- 8. 日期格式 ---------- */
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const pad = (n) => String(n).padStart(2, '0');
const fmtShort = (ts) => { const d = new Date(ts); return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`; };
const fmtStamp = (ts) => { const d = new Date(ts); return `${MONTHS[d.getMonth()]} ${pad(d.getDate())} · ${d.getFullYear()}`; };

/* ---------- 9. 渲染：侧边栏列表 ---------- */
const listEl       = $('#journalList');
const countEl      = $('#journalCount');
const topTitle     = $('#topTitle');
const emptyHint    = $('#emptyHint');
let renamingId = null; // 正在侧边栏里重命名的手账 id

// 图标都在 index.html 开头的图标表里，这里按名字取
const ico = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const ICON_EDIT = ico('edit');
const ICON_DEL  = ico('trash');

function renderJournalList() {
  listEl.innerHTML = '';
  countEl.textContent = `(${data.journals.length})`;

  for (const j of sortedJournals()) {
    const li = document.createElement('li');

    // 9-1 正在重命名：这一行显示成输入框
    if (j.id === renamingId) {
      const input = document.createElement('input');
      input.className = 'journal-rename user-text';
      input.value = j.title;
      input.maxLength = 60;
      fitUserFont(input);
      input.setAttribute('aria-label', '新标题');
      let done = false;
      const finish = (keep) => {
        if (done) return;
        done = true;
        renamingId = null;
        if (keep) renameJournal(j.id, input.value);
        renderAll();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
      li.appendChild(input);
      listEl.appendChild(li);
      requestAnimationFrame(() => { input.focus(); input.select(); });
      continue;
    }

    // 9-2 普通行：打开按钮 + 重命名 + 删除
    const active = j.id === data.currentId;
    li.className = 'journal-row' + (active ? ' is-active' : '');

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'journal-open';
    if (active) open.setAttribute('aria-current', 'page');
    const name = document.createElement('span');
    name.className = 'user-text';
    setUserText(name, j.title || DEFAULT_TITLE);   // 用 textContent，标题里有 < > 也不会被当成 HTML
    const time = document.createElement('time');
    time.dateTime = new Date(j.createdAt).toISOString();
    time.textContent = fmtShort(j.createdAt);
    // 第 6 步：打过卡的手账在日期前显示心情色点
    const right = document.createElement('span');
    right.className = 'jr-side';
    if (j.mood && MOODS[j.mood]) {
      const dot = document.createElement('span');
      dot.className = 'mood-dot';
      dot.style.background = MOODS[j.mood].color;
      dot.title = `心情：${MOODS[j.mood].label}`;
      right.appendChild(dot);
    }
    right.appendChild(time);
    open.append(name, right);
    open.addEventListener('click', () => switchJournal(j.id));
    open.addEventListener('dblclick', () => startRename(j.id));

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'row-action';
    renameBtn.title = '重命名';
    renameBtn.setAttribute('aria-label', `重命名「${j.title}」`);
    renameBtn.innerHTML = ICON_EDIT;
    renameBtn.addEventListener('click', () => startRename(j.id));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'row-action danger';
    delBtn.title = '删除';
    delBtn.setAttribute('aria-label', `删除「${j.title}」`);
    delBtn.innerHTML = ICON_DEL;
    delBtn.addEventListener('click', () => deleteJournal(j.id));

    li.append(open, renameBtn, delBtn);
    listEl.appendChild(li);
  }
}

/* ---------- 10. 渲染：画布上的当前手账 ---------- */
function renderCurrent() {
  const j = current();
  // 正在输入标题时不要覆盖输入框，否则光标会跳到末尾
  setUserText(topTitle, j.title || DEFAULT_TITLE);
  document.title = `${j.title || DEFAULT_TITLE} · Little Days`;
  applyPageSize(j);   // 先定纸张尺寸，后面的背景、元素都按这个尺寸画
  ensureHistory(j);   // 第 4 步：第一次打开这本手账时记下初始状态
  updateHistoryButtons();
  renderElements();   // 第 2 步：把这本手账的文字块画到纸上
  renderInspector();  // 第 2 步：刷新右侧属性面板
  renderTools();      // 第 6 步：心情、天气、字数跟着当前手账走
  renderBackground(); // 纸张背景（每本手账可以不同）
  renderBgPanel();
}

function renderAll() {
  renderJournalList();
  renderCurrent();
}

/* ---------- 11. 操作：新建 / 切换 / 重命名 / 删除 ---------- */
function newJournal() {
  const j = createJournal();
  data.journals.push(j);
  data.currentId = j.id;
  Store.save(data);
  renamingId = j.id;          // 新建后直接进入命名状态
  setSidebar(true);           // 手机上确保能看到输入框（桌面无影响）
  renderAll();
  toast('已新建一本手账');
}

function switchJournal(id) {
  if (id === data.currentId) { setSidebar(false); return; }
  data.currentId = id;
  Store.save(data);
  renderAll();
  setSidebar(false);          // 手机上选完自动收起侧边栏
}

function startRename(id) {
  renamingId = id;
  renderJournalList();
}

function renameJournal(id, rawTitle) {
  const j = data.journals.find((x) => x.id === id);
  if (!j) return;
  const title = rawTitle.trim().slice(0, 60) || DEFAULT_TITLE;
  if (title === j.title) return;
  j.title = title;
  commit(j);
}

async function deleteJournal(id) {
  const j = data.journals.find((x) => x.id === id);
  if (!j) return;
  const ok = await confirmDialog({
    title: '删除这本手账？',
    text: `「${j.title}」里的文字和贴纸会一起删除，删除后无法恢复。`,
    okText: '删除',
  });
  if (!ok) return;

  data.journals = data.journals.filter((x) => x.id !== id);
  // 删光了就自动补一本空白的，保证画布上永远有东西可编辑
  if (data.journals.length === 0) data.journals.push(createJournal());
  // 删除的是当前这本，就切到最新的一本
  if (data.currentId === id) data.currentId = sortedJournals()[0].id;
  Store.save(data);
  renderAll();
  toast(`已删除「${j.title}」`);
}

/* ---------- 12. 纸面标题（已删除） ----------
   纸上不再印手账名和日期；手账名在顶栏和“手账”列表里显示，在列表里改名。 */
$('#newJournalBtn').addEventListener('click', newJournal);

/* ---------- 13. 通用确认弹窗 ----------
   返回 Promise<boolean>：点“删除/确定”得到 true，取消、点遮罩、按 Esc 得到 false。
   第 4 步“清空页面”也会复用它。 */
const modal     = $('#confirmModal');
const modalOk   = $('#confirmOk');
const modalNo   = $('#confirmCancel');

function confirmDialog({ title, text, okText = '确定' }) {
  return new Promise((resolve) => {
    $('#confirmTitle').textContent = title;
    setUserText($('#confirmText'), text);
    modalOk.textContent = okText;
    const lastFocus = document.activeElement;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modalNo.focus();                       // 默认聚焦“取消”，防止误按回车删除

    const close = (result) => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      modalOk.removeEventListener('click', onOk);
      modalNo.removeEventListener('click', onNo);
      modal.removeEventListener('click', onMask);
      document.removeEventListener('keydown', onKey, true);
      if (lastFocus && lastFocus.isConnected) lastFocus.focus();
      resolve(result);
    };
    const onOk   = () => close(true);
    const onNo   = () => close(false);
    const onMask = (e) => { if (e.target === modal) close(false); };
    const onKey  = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };

    modalOk.addEventListener('click', onOk);
    modalNo.addEventListener('click', onNo);
    modal.addEventListener('click', onMask);
    document.addEventListener('keydown', onKey, true);
  });
}

/* ---------- 14. 多个标签页同步 ----------
   在另一个标签页里改了手账，这里会收到 storage 事件并刷新。 */
window.addEventListener('storage', (e) => {
  if (e.key !== STORE_KEY) return;
  const fresh = Store.load();
  if (!fresh || fresh.journals.length === 0) return;
  data = fresh;
  if (!data.journals.some((j) => j.id === data.currentId)) data.currentId = sortedJournals()[0].id;
  resetAllHistory();   // 别的标签页改了数据，本页的撤销记录已经对不上，清掉
  renderAll();
});

/* ============================================================
   第 2 步：文本模块 —— 文字块、直接在纸上编辑、字号/颜色/字体、拼写提示
   ============================================================ */

/* ---------- 15. 文字样式选项 ---------- */
const FONTS = {
  hand:  { label: '手写',   css: 'Caveat, "Comic Sans MS", cursive',            weight: 500 },
  round: { label: '圆体',   css: '"Patrick Hand", "Comic Sans MS", cursive',    weight: 400 },
  type:  { label: '打字机', css: '"Special Elite", "Courier New", monospace',   weight: 400 },
};
const INKS = [
  ['#2f2b27', '墨黑'], ['#45734f', '薄荷绿'], ['#3d6b8c', '钢笔蓝'],
  ['#c4553f', '番茄红'], ['#b07a2a', '焦糖'], ['#8a6aa0', '葡萄紫'],
  ['#5a2f63', '苯胺紫'], ['#6b2430', '酒红'], ['#4d5230', '橄榄'], ['#3b4660', '藏青'],
];
const TEXT_DEFAULTS = { size: 34, color: '#2f2b27', font: 'hand' };
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/* ---------- 16. 选中与编辑状态 ----------
   selectedId：当前选中的元素（不存进 localStorage，刷新后不保留选中）
   editingId ：正在纸上打字的文字块 */
let selectedId = null;
let editingId = null;
const layer = $('#elementLayer');
const elNodes = new Map();             // 元素 id → 画布上的 DOM 节点

const findEl = (id) => current().elements.find((e) => e.id === id);

function select(id) {
  if (editingId && editingId !== id) finishEdit();
  selectedId = id;
  refreshSelection();
  renderInspector();
}

// 只更新选中框和拖柄，不重建节点：
// 双击时第一下会触发选中，如果节点被重建，第二下就落在新节点上，浏览器可能认不出这是一次双击
function addHandle(node, cls, title) {
  const h = document.createElement('div');
  h.className = cls;
  h.title = title;
  node.appendChild(h);
}

function refreshSelection() {
  document.body.classList.toggle('has-selection', !!selectedId);
  elNodes.forEach((node, id) => {
    const item = findEl(id);
    const on = id === selectedId && id !== editingId;
    node.classList.toggle('is-selected', on);
    node.classList.toggle('is-locked', !!item?.locked);
    node.querySelectorAll('.handle').forEach((h) => h.remove());
    if (!on || item?.locked) return;               // 固定了的元素不显示拖柄
    if (node.classList.contains('el-sticker')) {
      // 贴纸 / 印章：四角缩放 + 顶部旋转
      for (const c of ['nw', 'ne', 'sw', 'se']) addHandle(node, `handle h-scale h-${c}`, '拖动缩放');
      addHandle(node, 'handle h-rotate', '拖动旋转（按住 Shift 每次转 15°）');
    } else {
      addHandle(node, 'handle resize-e', '拖动调整宽度');
      addHandle(node, 'handle h-rotate', '拖动旋转（按住 Shift 每次转 15°）');
    }
    // 四个角外侧的旋转感应区（看不见）：鼠标移到角的外面会变成旋转箭头，按住拖动即可旋转
    for (const c of ['nw', 'ne', 'sw', 'se']) addHandle(node, `handle h-rotzone h-rz-${c}`, '拖动旋转');
  });
  renderToolbar();
  syncSlip();
}

/* ---------- 17. 把元素画到纸上 ---------- */
function applyTextStyle(node, item) {
  const f = FONTS[item.font] || FONTS.hand;
  node.style.left = `${item.x}px`;
  node.style.top = `${item.y}px`;
  node.style.width = `${item.w}px`;
  node.style.fontSize = `${item.size}px`;
  node.style.color = item.color;
  node.style.fontFamily = f.css;
  node.style.fontWeight = f.weight;
  node.style.transform = item.rot ? `rotate(${item.rot}deg)` : '';
}

// 按元素类型套用位置、大小、角度
function applyElStyle(node, item) {
  if (item.type === 'text') applyTextStyle(node, item);
  else applyStickerStyle(node, item);
}

// 把角度规整到 -180 ~ 180 的整数
function normDeg(deg) {
  const d = ((Math.round(deg) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

function renderElements() {
  const j = current();
  if (selectedId && !findEl(selectedId)) selectedId = null;   // 切换手账或删除后清掉选中
  document.body.classList.toggle('has-selection', !!selectedId);

  layer.innerHTML = '';
  elNodes.clear();
  for (const item of j.elements) {
    // 第 3 步：贴纸（第 6 步的印章也按贴纸的方式显示）
    if (item.type === 'sticker' || item.type === 'stamp') {
      const info = stickerInfo(item);
      if (!info) continue;                     // 素材被移除时跳过，不让页面出错
      const node = document.createElement('div');
      node.className = 'el el-sticker';
      node.dataset.id = item.id;
      node.title = info.label;
      const img = new Image();                 // 用 <img> 显示：每张贴纸的 SVG 互不干扰，也更省内存
      img.src = svgDataUrl(info.svg);
      img.alt = '';
      img.draggable = false;
      node.appendChild(img);
      applyStickerStyle(node, item);
      layer.appendChild(node);
      elNodes.set(item.id, node);
      continue;
    }
    if (item.type !== 'text') continue;
    const node = document.createElement('div');
    node.className = 'el el-text' + (item.id === selectedId ? ' is-selected' : '');
    node.dataset.id = item.id;
    applyTextStyle(node, item);

    const span = document.createElement('span');
    if (item.text) span.textContent = item.text;          // textContent：用户输入不会被当成 HTML
    else { span.textContent = 'Write something…'; span.style.opacity = '.35'; }
    node.appendChild(span);

    if (item.id === editingId) node.style.visibility = 'hidden';   // 编辑时由输入框代替
    layer.appendChild(node);
    elNodes.set(item.id, node);
  }
  refreshSelection();
  emptyHint.hidden = j.elements.length > 0;
  updateWordCount();   // 第 6 步
}

/* ---------- 18. 新建 / 删除文字块 ---------- */
function addText(x, y) {
  const j = current();
  const count = j.elements.length;
  // 没给位置（点按钮添加）时，往下错开，避免叠在一起
  x = x ?? 96;
  y = y ?? 190 + (count % 10) * 80;
  // 新文字块沿用上一个文字块的样式，写日记时不用每次都重新设置
  const last = [...j.elements].reverse().find((e) => e.type === 'text');
  const item = {
    id: uid(),
    type: 'text',
    text: '',
    x: clamp(Math.round(x), 16, PAGE_W - 180),
    y: clamp(Math.round(y), 140, PAGE_H - 60),
    w: 0,
    size: last?.size ?? TEXT_DEFAULTS.size,
    color: last?.color ?? TEXT_DEFAULTS.color,
    font: last?.font ?? TEXT_DEFAULTS.font,
  };
  item.w = clamp(PAGE_W - item.x - 64, 160, 600);
  j.elements.push(item);
  commit(j, { group: `text:${item.id}` });   // 和接下来的打字合并：撤销一次就整块去掉
  startEdit(item.id);
}

function removeElement(id, { silent = false } = {}) {
  if (editingId === id) {                       // 正在编辑的文字块被删除：先收掉编辑框
    const ta = $('#textEditor');
    if (ta) { ta.removeEventListener('blur', ta._onBlur); ta.remove(); }
    editingId = null;
  }
  const j = current();
  j.elements = j.elements.filter((e) => e.id !== id);
  if (selectedId === id) selectedId = null;
  commit(j);
  renderElements();
  renderInspector();
  if (!silent) toast('已删除');
}

/* ---------- 19. 直接在纸上打字 ----------
   编辑时把文字块换成一个样式完全相同的 <textarea>：
   开启浏览器自带拼写检查（红色波浪线，右键可选正确拼写），高度随内容自动增长。 */
function startEdit(id) {
  const item = findEl(id);
  if (!item || item.type !== 'text') return;
  if (item.locked) { toast('这个元素已固定，先解除才能改字'); return; }
  if (editingId === id) { $('#textEditor')?.focus(); return; }
  if (editingId && editingId !== id) finishEdit();
  editingId = id;
  selectedId = id;
  renderElements();
  if ($('#insSpell')?.dataset.id !== id) renderInspector();   // 面板已经是这个文字块的，就不重建

  const ta = document.createElement('textarea');
  ta.id = 'textEditor';
  ta.className = 'el-editor';
  ta.value = item.text;
  ta.spellcheck = true;
  ta.lang = 'en';
  ta.placeholder = 'Dear diary, today…';
  ta.setAttribute('autocapitalize', 'sentences');
  ta.setAttribute('aria-label', '编辑文字块（Esc 或 Ctrl/⌘+Enter 完成）');
  applyTextStyle(ta, item);

  const autosize = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
  ta.addEventListener('input', () => {
    item.text = ta.value;
    autosize();
    commit(current(), { group: `text:${item.id}` });   // 一次编辑里打的字算一步
    updateWordCount();                                  // 第 6 步：边写边更新字数
    scheduleSpell(item);
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      e.stopPropagation();
      ta.blur();
    }
  });
  // 失去焦点 = 编辑结束。例外：正在点右侧属性面板（改字体、颜色、字号……），这时继续编辑
  ta._onBlur = () => { if (!keepEditing) finishEdit(); };
  ta._autosize = autosize;
  ta.addEventListener('blur', ta._onBlur);

  page.appendChild(ta);
  autosize();
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

function finishEdit() {
  if (!editingId) return;
  const id = editingId;
  editingId = null;
  const ta = $('#textEditor');
  if (ta) { ta.removeEventListener('blur', ta._onBlur); ta.remove(); }
  const item = findEl(id);
  if (item && !item.text.trim()) { removeElement(id, { silent: true }); return; }  // 什么都没写就不留下空块
  commit();
  renderElements();
  // 不重建属性面板：用户常常是点了面板里的滑块才结束编辑，重建会让这次拖动失效
  if (item) renderSpell(item); else renderInspector();
}

/* 编辑文字时去点右侧属性面板：
   以前一点面板，编辑框就失去焦点 → 当成“编辑结束” → 还没打字的新文字块被当成空块删掉，面板也跟着跳走。
   现在按下面板时先标记 keepEditing，松手后把光标放回编辑框，可以先选好字体、颜色再打字。 */
let keepEditing = false;
$('#inspector').addEventListener('pointerdown', () => {
  if (!editingId) return;
  keepEditing = true;
  document.addEventListener('pointerup', () => {
    setTimeout(() => {
      keepEditing = false;
      const ta = $('#textEditor');
      if (!editingId || !ta) return;
      // 正在用取色器、输入框的话不抢焦点
      const ae = document.activeElement;
      if (ae && ae !== ta && ae.matches('input[type="color"], input[type="text"], input[type="number"], textarea, select')) return;
      ta.focus({ preventScroll: true });
    }, 0);
  }, { once: true });
}, true);

/* ---------- 20. 拖动位置、拖动宽度 ----------
   在元素层上统一处理指针事件（事件委托），
   屏幕上移动的像素要除以缩放比例 scale，换算成纸面坐标。 */
let drag = null;

let lastMoved = false;    // 刚才那一下是拖动还是点
let cycleTimer = null;   // “再点一下选中下面那层”的延时，双击时会被取消

layer.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  const node = e.target.closest('.el');
  if (!node) {                               // 点到纸面空白处：取消选中
    if (selectedId) select(null);
    return;
  }
  const item = findEl(node.dataset.id);
  if (!item) return;
  if (editingId) finishEdit();
  const wasSelected = selectedId === item.id;
  if (!wasSelected) select(item.id);
  const cls = e.target.classList;
  const mode = item.locked ? 'none'
    : cls.contains('resize-e') ? 'resize'
    : cls.contains('h-scale') ? 'scale'
    : cls.contains('h-rotate') || cls.contains('h-rotzone') ? 'rotate'
    : 'move';
  // 元素中心在屏幕上的位置：缩放和旋转都围绕它计算
  const r = node.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  drag = {
    id: item.id, mode, wasSelected,
    sx: e.clientX, sy: e.clientY, cx, cy,
    ox: item.x, oy: item.y, ow: item.w, osize: item.size, orot: item.rot || 0,
    d0: Math.hypot(e.clientX - cx, e.clientY - cy) || 1,
    a0: Math.atan2(e.clientY - cy, e.clientX - cx),
    moved: false,
  };
  if (mode !== 'move' && mode !== 'none') page.classList.add('is-transforming');
  layer.setPointerCapture(e.pointerId);
  e.preventDefault();
});

layer.addEventListener('pointermove', (e) => {
  if (!drag || drag.mode === 'none') return;
  const item = findEl(drag.id);
  const node = elNodes.get(drag.id);
  if (!item || !node) return;
  const dx = (e.clientX - drag.sx) / scale;
  const dy = (e.clientY - drag.sy) / scale;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 2) {
    drag.moved = true;
    page.classList.add('is-transforming');   // 拖动时先藏起工具条，松手再出现
  }
  if (!drag.moved) return;

  if (drag.mode === 'move') {
    item.x = Math.round(clamp(drag.ox + dx, 40 - elWidth(item), PAGE_W - 40));
    item.y = Math.round(clamp(drag.oy + dy, 40 - elHeight(item), PAGE_H - 40));
    node.style.left = `${item.x}px`;
    node.style.top = `${item.y}px`;
  } else if (drag.mode === 'scale') {
    // 等比缩放：按“鼠标到中心的距离”变化的比例放大缩小，中心位置不动
    const ratio = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) / drag.d0;
    const size = Math.round(clamp(drag.osize * ratio, STICKER_MIN, STICKER_MAX));
    const ocx = drag.ox + drag.osize / 2, ocy = drag.oy + drag.osize / 2;
    Object.assign(item, { size, x: Math.round(ocx - size / 2), y: Math.round(ocy - size / 2) });
    applyStickerStyle(node, item);
    syncStickerSlider(item);
  } else if (drag.mode === 'rotate') {
    // 旋转：鼠标绕中心转了多少度，元素就转多少度
    // 不做自动吸附，任意角度都能停；按住 Shift 才按 15° 一格转
    let deg = drag.orot + (Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) - drag.a0) * 180 / Math.PI;
    if (e.shiftKey) deg = Math.round(deg / 15) * 15;
    item.rot = normDeg(deg);
    applyElStyle(node, item);
    syncRotSlider(item);
    showRotBadge(node, item.rot);
  } else {
    item.w = Math.round(clamp(drag.ow + dx, 80, PAGE_W));
    node.style.width = `${item.w}px`;
    syncWidthSlider(item);
  }
});

const endDrag = (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  lastMoved = d.moved;
  page.classList.remove('is-transforming');
  hideRotBadge();
  if (d.moved) {
    commit();
    positionToolbar();
    return;
  }
  if (d.mode === 'none' && e?.type === 'pointerup' && !d.wasSelected) toast('这个元素已固定，点工具条上的锁可以解除');
  // 没有拖动、而且它本来就是选中的：再点一下 → 选中重叠在它下面的那一个
  if (d.wasSelected && e?.type === 'pointerup') {
    const x = e.clientX, y = e.clientY;
    clearTimeout(cycleTimer);
    cycleTimer = setTimeout(() => selectBelow(x, y, d.id), 260);
  }
};
layer.addEventListener('pointerup', endDrag);
layer.addEventListener('pointercancel', endDrag);
// 手机：半屏面板开着时，点一下露出来的纸面就收起面板；拖动贴纸不算。点到的是贴纸或文字，就接着打开它的属性
viewport.addEventListener('pointerdown', () => { lastMoved = false; }, true);
viewport.addEventListener('pointerup', (e) => {
  if (!isNarrow() || !document.body.classList.contains('sidebar-open') || lastMoved) return;
  if (document.elementFromPoint(e.clientX, e.clientY)?.closest('.el')) setSidebar(false); else dismissSidebar();
});

// 在点击位置找出所有叠在一起的元素（从上到下），选中当前这个的下一个；到底了就回到最上面
function selectBelow(x, y, currentId) {
  const stack = [];
  for (const n of document.elementsFromPoint(x, y)) {
    const el = n.closest?.('.el');
    if (el && layer.contains(el) && !stack.includes(el)) stack.push(el);
  }
  if (stack.length < 2) return;
  const i = stack.findIndex((n) => n.dataset.id === currentId);
  const next = stack[(i + 1) % stack.length];
  select(next.dataset.id);
  const it = findEl(next.dataset.id);
  const name = it.type === 'text' ? '文字块' : (stickerInfo(it)?.label || '贴纸');
  toast(`已选中下面一层的「${name}」，再点一次继续往下`);
}

// 双击文字块：编辑；双击空白处：在那里新建文字块
layer.addEventListener('dblclick', (e) => {
  clearTimeout(cycleTimer);                  // 双击是要编辑，不是要选下面那层
  // 按下时用了 setPointerCapture，双击事件的 target 会变成整个元素层，要按坐标找真正点到的元素
  const hit = document.elementFromPoint(e.clientX, e.clientY) || e.target;
  const node = hit.closest('.el-text');
  if (node) { startEdit(node.dataset.id); return; }
  if (hit.closest('.el')) return;
  const rect = page.getBoundingClientRect();
  addText((e.clientX - rect.left) / scale - 10, (e.clientY - rect.top) / scale - 24);
});

/* ---------- 21. 键盘快捷键 ----------
   选中元素后：Enter 编辑、Delete/Backspace 删除、方向键微调（Shift 加速） */
document.addEventListener('keydown', (e) => {
  if (!selectedId || editingId) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (!modal.classList.contains('hidden')) return;
  const item = findEl(selectedId);
  if (!item) return;
  // Ctrl/⌘ 组合键：复制、固定、调整图层（Ctrl/⌘+Z 撤销在第 30 段处理）
  if (e.ctrlKey || e.metaKey) {
    if (e.altKey) return;
    const k = e.key.toLowerCase();
    const act = k === 'd' ? 'dup'
      : k === 'l' ? 'lock'
      : (e.code === 'BracketRight' || k === ']' || k === '}') ? (e.shiftKey ? 'top' : 'up')
      : (e.code === 'BracketLeft' || k === '[' || k === '{') ? (e.shiftKey ? 'bottom' : 'down')
      : null;
    if (act) { e.preventDefault(); elementAction(act, item.id); }
    return;
  }
  const step = e.shiftKey ? 10 : 2;
  const isMoveKey = e.key.startsWith('Arrow');
  if (item.locked && (isMoveKey || e.key === 'Delete' || e.key === 'Backspace')) {
    toast('这个元素已固定，按 Ctrl/⌘+L 或点工具条上的锁解除');
    e.preventDefault();
    return;
  }
  if ((e.key === '[' || e.key === ']' || e.key === '{' || e.key === '}') && !e.ctrlKey && !e.metaKey) {
    if (item.locked) { toast('这个元素已固定，先解除才能旋转'); e.preventDefault(); return; }
    const dir = e.key === '[' || e.key === '{' ? -1 : 1;
    rotateBy(item, dir * (e.shiftKey ? 15 : 1));
    e.preventDefault();
    return;
  }
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (moves[e.key]) {
    item.x = clamp(item.x + moves[e.key][0], 40 - elWidth(item), PAGE_W - 40);
    item.y = clamp(item.y + moves[e.key][1], 40 - elHeight(item), PAGE_H - 40);
    commit(current(), { group: `nudge:${item.id}` });   // 连续按方向键算一步
    renderElements();
    e.preventDefault();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    removeElement(item.id);
    e.preventDefault();
  } else if (e.key === 'Enter' && item.type === 'text') {
    startEdit(item.id);
    e.preventDefault();
  }
});

/* ---------- 21-1. 旋转小工具 ----------
   · rotateBy：按给定角度转（键盘、按钮、滚轮都用它），连续操作合并成一步撤销
   · 角度提示：拖动旋转时在元素旁边显示当前角度
   · 滚轮：选中元素后，按住 Alt（Mac 是 Option）滚动滚轮旋转 */
function rotateBy(item, delta) {
  item.rot = normDeg((item.rot || 0) + delta);
  const node = elNodes.get(item.id);
  if (node) applyElStyle(node, item);
  commit(current(), { group: `rot:${item.id}` });
  syncRotSlider(item);
  positionToolbar();
}

let rotBadge = null;
function showRotBadge(node, deg) {
  if (!rotBadge) {
    rotBadge = document.createElement('div');
    rotBadge.className = 'rot-badge';
    document.body.appendChild(rotBadge);
  }
  const r = node.getBoundingClientRect();
  rotBadge.textContent = `${deg}°`;
  rotBadge.style.left = `${r.left + r.width / 2}px`;
  rotBadge.style.top = `${r.bottom + 10}px`;
  rotBadge.hidden = false;
}
function hideRotBadge() { if (rotBadge) rotBadge.hidden = true; }

let wheelTimer = null;
let wheelAcc = 0;   // 滚轮累计量
layer.addEventListener('wheel', (e) => {
  if (!selectedId) return;
  const overSelected = e.target.closest('.el')?.dataset.id === selectedId;
  if (!overSelected && !e.altKey) return;            // 不在选中的元素上：正常滚动页面
  const item = findEl(selectedId);
  if (!item || item.locked) return;
  e.preventDefault();                                   // 不让页面跟着滚动
  // 转多少跟着滚多少走：鼠标滚轮一格（约 100）≈ 5°；触控板滚动很细碎，累计够 20 才转 1°
  const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1;   // 按行、按页滚动时换算成像素
  wheelAcc += (e.deltaY || e.deltaX) * unit;
  const deg = Math.trunc(wheelAcc / 20);
  if (!deg) return;
  wheelAcc -= deg * 20;
  rotateBy(item, e.shiftKey ? Math.sign(deg) * 15 : deg);   // 按住 Shift：每格 15°
  const node = elNodes.get(item.id);
  if (node) showRotBadge(node, item.rot);
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { hideRotBadge(); wheelAcc = 0; }, 700);
}, { passive: false });

// 属性面板里的“角度”控件：滑块 + 精确数值 + 微调按钮，文字块和贴纸共用
function buildRotateControl(item, update) {
  const box = document.createElement('div');
  box.className = 'rot-box';
  box.innerHTML = `
    <div class="p-s">${ico('rotate')}
      <span class="p-n">角度<button type="button" class="help-btn" aria-expanded="false" aria-label="怎么旋转" title="怎么旋转">?</button></span>
      <input id="insRot" type="range" min="-180" max="180" step="1" aria-label="角度">
      <span class="p-num"><input id="insRotNum" type="number" min="-180" max="180" step="1" aria-label="角度（度）">°</span>
    </div>
    <p class="rot-help" hidden>拖顶部圆点，或拖四个角的外侧旋转（按住 Shift 每次 15°）；鼠标停在元素上滚动滚轮也能转；键盘 [ ] 微调。</p>
    <div class="p-rot" role="group" aria-label="微调角度">
      <button type="button" data-rot="-15" title="逆时针转 15°（Shift + [）">−15°</button>
      <button type="button" data-rot="-1" title="逆时针转 1°（[）">−1°</button>
      <button type="button" data-rot="0" title="回到 0°">摆正</button>
      <button type="button" data-rot="1" title="顺时针转 1°（]）">+1°</button>
      <button type="button" data-rot="15" title="顺时针转 15°（Shift + ]）">+15°</button>
    </div>`;
  const helpBtn = box.querySelector('.help-btn');
  helpBtn.addEventListener('click', () => {
    const p = box.querySelector('.rot-help');
    p.hidden = !p.hidden;
    helpBtn.setAttribute('aria-expanded', String(!p.hidden));
  });
  const slider = box.querySelector('#insRot');
  const num = box.querySelector('#insRotNum');
  const show = () => { slider.value = item.rot || 0; num.value = item.rot || 0; paintRange(slider); };
  show();
  slider.addEventListener('input', () => { update({ rot: normDeg(+slider.value) }); num.value = item.rot; });
  num.addEventListener('change', () => { update({ rot: normDeg(+num.value || 0) }); show(); });
  box.querySelectorAll('[data-rot]').forEach((b) => b.addEventListener('click', () => {
    const d = +b.dataset.rot;
    update({ rot: d === 0 ? 0 : normDeg((item.rot || 0) + d) });
    show();
  }));
  if (item.locked) box.querySelectorAll('input, button').forEach((el) => { el.disabled = true; });
  return box;
}

/* ---------- 22. 属性面板 ---------- */
const inspectorBody = $('#inspectorBody');

function renderInspector() {
  inspectorBody.innerHTML = '';
  const item = selectedId ? findEl(selectedId) : null;
  if (!item) return;                    // 没有选中元素时整块面板都收起来
  inspectorBody.className = `props props-${item.type}`;
  if (inspectorBody.dataset.id !== item.id) inspectorBody.scrollTop = 0;   // 换了一个元素，从头看起
  inspectorBody.dataset.id = item.id;
  setUserText($('#slipName'), item.type === 'text' ? '文字块' : stickerInfo(item)?.label || '');
  if (item.type === 'text') buildTextInspector(item);
  if (item.type === 'sticker' || item.type === 'stamp') buildStickerInspector(item);
  inspectorBody.classList.toggle('is-locked', !!item.locked);
  if (item.locked) {
    const bar = document.createElement('div');
    bar.className = 'lock-banner';
    bar.innerHTML = `${ico('lock')}<span>已固定，不能移动、缩放或修改</span>`;
    const unlock = document.createElement('button');
    unlock.type = 'button';
    unlock.textContent = '解除';
    unlock.addEventListener('click', () => elementAction('lock', item.id));
    bar.appendChild(unlock);
    inspectorBody.prepend(bar);
  }
  inspectorBody.querySelectorAll('input[type="range"]').forEach(paintRange);
}

// 滑块左边走过的那一段画成紫色：把当前比例写进 --p，样式在 css/style.css
function paintRange(el) {
  el.style.setProperty('--p', `${((el.value - el.min) / (el.max - el.min)) * 100}%`);
}
document.addEventListener('input', (e) => { if (e.target.type === 'range') paintRange(e.target); }, true);

function buildTextInspector(item) {
  inspectorBody.innerHTML = `
    <div id="insFonts" class="p-fonts" role="group" aria-label="字体"></div>
    <div id="insInks" class="inks" role="group" aria-label="颜色"></div>
    <div class="p-ss">
      <label class="p-s">${ico('size')}<span class="p-n">字号</span><input id="insSize" type="range" min="14" max="96" step="1" aria-label="字号"><output id="insSizeOut"></output></label>
      <label class="p-s">${ico('fit')}<span class="p-n">宽度</span><input id="insWidth" type="range" min="80" max="${PAGE_W}" step="2" aria-label="宽度"><output id="insWidthOut"></output></label>
    </div>
    <section class="p-spell">
      <div class="row-between"><span class="p-lab">拼写提示</span>
        <button type="button" id="insFixAll" class="btn-text" hidden>全部改正</button></div>
      <ul id="insSpell"></ul>
    </section>`;

  // 修改样式：改数据 → 保存 → 重画纸面（属性面板不重建，滑块不会丢焦点）
  const update = (patch) => {
    Object.assign(item, patch);
    // 同一个属性连续调整（拖滑块）算一步撤销
    commit(current(), { group: `style:${item.id}:${Object.keys(patch).join(',')}` });
    renderElements();
    const ed = $('#textEditor');                 // 边打字边改样式：编辑框也马上变
    if (ed && editingId === item.id) { applyTextStyle(ed, item); ed._autosize?.(); }
  };

  // 字体
  const fontBox = $('#insFonts');
  for (const [key, f] of Object.entries(FONTS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span>Little</span>';
    b.firstChild.style.fontFamily = f.css;
    b.append(f.label);
    b.setAttribute('aria-pressed', String(item.font === key));
    b.addEventListener('click', () => {
      update({ font: key });
      fontBox.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    fontBox.appendChild(b);
  }

  // 字号
  const size = $('#insSize');
  size.value = item.size;
  $('#insSizeOut').textContent = `${item.size}px`;
  size.addEventListener('input', () => {
    $('#insSizeOut').textContent = `${size.value}px`;
    update({ size: +size.value });
  });

  // 颜色：6 个预设 + 自定义取色器
  const inkBox = $('#insInks');
  const markInk = () => inkBox.querySelectorAll('.ink-swatch').forEach((s) =>
    s.setAttribute('aria-pressed', String(s.dataset.color.toLowerCase() === item.color.toLowerCase())));
  for (const [color, name] of INKS) {
    const s = document.createElement('button');
    s.type = 'button';
    s.className = 'ink-swatch';
    s.style.background = color;
    s.dataset.color = color;
    s.title = name;
    s.setAttribute('aria-label', `颜色：${name}`);
    s.addEventListener('click', () => { update({ color }); custom.value = color; markInk(); });
    inkBox.appendChild(s);
  }
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.value = item.color;
  custom.title = '自定义颜色';
  custom.setAttribute('aria-label', '自定义颜色');
  custom.className = 'ink-any';
  custom.addEventListener('input', () => { update({ color: custom.value }); markInk(); });
  inkBox.appendChild(custom);
  markInk();

  // 宽度
  const width = $('#insWidth');
  syncWidthSlider(item);
  width.addEventListener('input', () => {
    $('#insWidthOut').textContent = `${width.value}px`;
    update({ w: +width.value });
  });

  // 角度：放在“宽度”下面
  width.closest('label').after(buildRotateControl(item, (patch) => {
    Object.assign(item, patch);
    const node = elNodes.get(item.id);
    if (node) applyTextStyle(node, item);
    const ed = $('#textEditor');
    if (ed && editingId === item.id) applyTextStyle(ed, item);
    commit(current(), { group: `rot:${item.id}` });
    positionToolbar();
  }));

  // 拼写提示
  $('#insSpell').dataset.id = item.id;
  $('#insFixAll').addEventListener('click', () => {
    let text = item.text;
    for (let i = 0; i < 5; i++) {                // 改完可能露出新问题（如重复词），最多再查几轮
      const fixes = checkText(text);
      if (!fixes.length) break;
      text = fixes.reduce((t, f) => f.apply(t), text);
    }
    update({ text });
    renderSpell(item);
    toast('已全部改正');
  });
  renderSpell(item);
  appendArrangeControls(item);   // 第 4 步：图层顺序、复制
  inspectorBody.querySelector('.arrange-box').append(inspectorBody.querySelector('.p-spell'));   // 拼写提示放在图层按钮下面，不另占一行
}

// 拖动宽度拖柄时，同步右侧滑块
function syncWidthSlider(item) {
  const width = $('#insWidth');
  if (!width || selectedId !== item.id) return;
  width.value = item.w;
  $('#insWidthOut').textContent = `${item.w}px`;
  paintRange(width);
}

/* ---------- 23. 基础拼写提示 ----------
   浏览器自带的拼写检查只在编辑时显示波浪线；
   这里再用一份“常见拼错单词表”和几条规则，在属性面板里列出可一键改正的建议：
   · 常见拼写错误（recieve → receive）
   · 缩写漏了撇号（dont → don't，im → I'm）
   · 单独的 i 应该大写
   · 连续重复的词（the the）
   · 句首字母小写、连续空格 */
const TYPOS = {
  // 缩写
  im: "I'm", ive: "I've", "i'm": "I'm", "i've": "I've", "i'll": "I'll", "i'd": "I'd",
  dont: "don't", didnt: "didn't", doesnt: "doesn't", isnt: "isn't", wasnt: "wasn't", werent: "weren't",
  arent: "aren't", cant: "can't", couldnt: "couldn't", wouldnt: "wouldn't", shouldnt: "shouldn't",
  havent: "haven't", hasnt: "hasn't", hadnt: "hadn't", youre: "you're", theyre: "they're",
  thats: "that's", whats: "what's", theres: "there's", heres: "here's", wouldve: "would've",
  couldve: "could've", shouldve: "should've", lets: null, // lets 本身是正确单词，不提示
  // 手滑打错
  teh: 'the', hte: 'the', adn: 'and', nad: 'and', taht: 'that', waht: 'what', wnat: 'want', jsut: 'just',
  konw: 'know', knwo: 'know', liek: 'like', mroe: 'more', peopel: 'people', becasue: 'because',
  becuase: 'because', beacuse: 'because', becuse: 'because', goign: 'going', gonig: 'going', whcih: 'which',
  wich: 'which', whith: 'with', thnak: 'thank', thnaks: 'thanks', abotu: 'about', frist: 'first',
  // 常见拼错
  recieve: 'receive', recieved: 'received', beleive: 'believe', belive: 'believe', freind: 'friend',
  freinds: 'friends', wierd: 'weird', untill: 'until', alot: 'a lot', aswell: 'as well', thier: 'their',
  occured: 'occurred', seperate: 'separate', definately: 'definitely', definatly: 'definitely',
  accomodate: 'accommodate', acheive: 'achieve', adress: 'address', agian: 'again', begining: 'beginning',
  beautifull: 'beautiful', beatiful: 'beautiful', buisness: 'business', calender: 'calendar',
  diffrent: 'different', dissapoint: 'disappoint', dissapointed: 'disappointed', embarass: 'embarrass',
  embarassed: 'embarrassed', enviroment: 'environment', excercise: 'exercise', exersice: 'exercise',
  existance: 'existence', familar: 'familiar', finaly: 'finally', foriegn: 'foreign', fourty: 'forty',
  goverment: 'government', grammer: 'grammar', happend: 'happened', happyness: 'happiness',
  immediatly: 'immediately', independant: 'independent', interupt: 'interrupt', knowlege: 'knowledge',
  libary: 'library', neccessary: 'necessary', necesary: 'necessary', noticable: 'noticeable',
  ocassion: 'occasion', occassion: 'occasion', peice: 'piece', prefered: 'preferred', probaly: 'probably',
  probabaly: 'probably', realy: 'really', reallly: 'really', recomend: 'recommend', remeber: 'remember',
  rember: 'remember', resturant: 'restaurant', resteraunt: 'restaurant', restaraunt: 'restaurant',
  rythm: 'rhythm', sence: 'sense', similiar: 'similar', sincerly: 'sincerely', speach: 'speech',
  succesful: 'successful', successfull: 'successful', sucess: 'success', suprise: 'surprise',
  surprize: 'surprise', suprised: 'surprised', tecnology: 'technology', togehter: 'together',
  tommorow: 'tomorrow', tomorow: 'tomorrow', tommorrow: 'tomorrow', tounge: 'tongue', truely: 'truly',
  usualy: 'usually', vaccum: 'vacuum', writting: 'writing', yesturday: 'yesterday', yesterady: 'yesterday',
  tonite: 'tonight', morining: 'morning', mornig: 'morning', evenign: 'evening', breakfest: 'breakfast',
  delicous: 'delicious', delicios: 'delicious', chocolote: 'chocolate', coffe: 'coffee',
  favorit: 'favorite', favourate: 'favourite', favorate: 'favorite', hapy: 'happy', exausted: 'exhausted',
  tierd: 'tired', studing: 'studying', lerning: 'learning', buisy: 'busy', bussy: 'busy',
  enjoied: 'enjoyed', stoped: 'stopped', runing: 'running', swiming: 'swimming', shoping: 'shopping',
  geting: 'getting', siting: 'sitting', writen: 'written', comming: 'coming', excited: null,
  exicted: 'excited', excitied: 'excited', intresting: 'interesting', intrested: 'interested',
  wating: 'waiting', alredy: 'already', allready: 'already', anyways: 'anyway', everytime: 'every time',
  somthing: 'something', someting: 'something', nothign: 'nothing', evrything: 'everything',
  everyting: 'everything', beatuiful: 'beautiful', wether: null,
  // 不规则动词的常见错误
  buyed: 'bought', goed: 'went', eated: 'ate', thinked: 'thought', teached: 'taught', catched: 'caught',
  sleeped: 'slept', feeled: 'felt', bringed: 'brought', drinked: 'drank', runned: 'ran', swimmed: 'swam',
  // 日期
  wensday: 'Wednesday', wednsday: 'Wednesday', tuseday: 'Tuesday', thursay: 'Thursday',
  febuary: 'February', saterday: 'Saturday',
  // 手账里常写的词
  medecine: 'medicine', medicin: 'medicine', ointmant: 'ointment', oitment: 'ointment',
  coconot: 'coconut', cocunut: 'coconut', bycicle: 'bicycle', umbrela: 'umbrella', weater: 'weather',
};

const WORD_RE = /[A-Za-z][A-Za-z'’]*/g;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 保留原词的大小写习惯：Teh → The，TEH → THE
function matchCase(orig, rep) {
  if (orig.length > 1 && orig === orig.toUpperCase()) return rep.toUpperCase();
  if (orig[0] === orig[0].toUpperCase()) return rep[0].toUpperCase() + rep.slice(1);
  return rep;
}
// 只替换完整单词（不会把 "item" 里的 "im" 也换掉）
function replaceWord(text, word, to) {
  const re = new RegExp(`(^|[^A-Za-z'’])${escRe(word)}(?![A-Za-z'’])`, 'g');
  return text.replace(re, (_, before) => before + to);
}

const SENTENCE_START = /(^|[.!?]["')\]]?\s+|\n\s*)([a-z])/g;

function checkText(text) {
  const fixes = [];
  const seen = new Set();

  // ① 单词：拼错 / 缩写 / 单独的 i
  for (const m of text.matchAll(WORD_RE)) {
    const word = m[0];
    const key = word.toLowerCase().replace(/’/g, "'");
    let to = null;
    let kind = '拼写';
    // Object.hasOwn：避免 "constructor" 这类单词查到对象自带的属性
    const rep = Object.hasOwn(TYPOS, key) ? TYPOS[key] : null;
    if (key === 'i') {
      if (word === 'i') { to = 'I'; kind = '大写'; }
    } else if (rep) {
      to = matchCase(word, rep);
      if (rep.includes("'")) kind = '缩写';
    }
    if (to && to !== word && !seen.has(word)) {
      seen.add(word);
      fixes.push({ kind, from: word, to, apply: (t) => replaceWord(t, word, to) });
    }
  }

  // ② 连续重复的词：the the → the
  for (const m of text.matchAll(/\b([A-Za-z]+)\s+\1\b/gi)) {
    const k = m[0].toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    const re = new RegExp(`\\b(${escRe(m[1])})\\s+\\1\\b`, 'gi');
    fixes.push({ kind: '重复', from: m[0], to: m[1], apply: (t) => t.replace(re, '$1') });
  }

  // ③ 句首字母小写
  const caps = [...text.matchAll(SENTENCE_START)].length;
  if (caps) {
    fixes.push({
      kind: '句首', from: `${caps} 处句首小写`, to: '首字母大写',
      apply: (t) => t.replace(SENTENCE_START, (_, before, c) => before + c.toUpperCase()),
    });
  }

  // ④ 连续空格
  if (/[^\s][^\S\n]{2,}(?=\S)/.test(text)) {
    fixes.push({ kind: '空格', from: '连续空格', to: '一个空格', apply: (t) => t.replace(/([^\s])[^\S\n]{2,}(?=\S)/g, '$1 ') });
  }
  return fixes;
}

function renderSpell(item) {
  const ul = $('#insSpell');
  if (!ul || ul.dataset.id !== item.id) return;   // 属性面板已经换成别的元素了
  const fixes = checkText(item.text);
  ul.innerHTML = '';
  $('#insFixAll').hidden = fixes.length < 2;

  if (!fixes.length) {
    const li = document.createElement('li');
    li.className = 'note';
    li.textContent = item.text.trim() ? '没有发现常见拼写问题。' : '写点英文后，这里会给出拼写建议。';
    ul.appendChild(li);
    return;
  }
  for (const fix of fixes) {
    const li = document.createElement('li');
    li.className = 'fix';

    const tag = document.createElement('span');
    tag.className = 'fix-k';
    tag.textContent = fix.kind;

    const body = document.createElement('span');
    body.className = 'fix-t';
    const from = document.createElement('s');
    from.textContent = fix.from;
    const to = document.createElement('b');
    to.textContent = fix.to;
    body.append(from, ' → ', to);
    body.title = body.textContent;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-text';
    btn.textContent = '改正';
    btn.addEventListener('click', () => {
      item.text = fix.apply(item.text);
      commit();
      renderElements();
      renderSpell(item);
    });

    li.append(tag, body, btn);
    ul.appendChild(li);
  }
}

// 打字时不必每个字母都检查一次：停顿 250ms 后再刷新建议
let spellTimer;
function scheduleSpell(item) {
  clearTimeout(spellTimer);
  spellTimer = setTimeout(() => renderSpell(item), 250);
}

/* ============================================================
   第 3 步：贴纸素材库
   ============================================================ */

/* ---------- 25. 贴纸素材（手绘风 SVG） ----------
   每张贴纸都是 120×120 的 SVG：统一的深棕描边 + 柔和填色。
   直接写在代码里，不依赖外部图片，离线也能用，导出图片时也能直接画到画布上。 */
const LINE = '#3b302a';
const svgWrap = (inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><g stroke="${LINE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;

// Claude 小贴纸：奶油色圆角底 + 橙色放射状线条，是手绘风的致敬，并非官方 Logo
const claudeRays = Array.from({ length: 12 }, (_, i) => {
  const a = (i * 30 - 90) * Math.PI / 180;
  const r1 = 9, r2 = i % 2 ? 30 : 37;
  const p = (r) => `${(60 + Math.cos(a) * r).toFixed(1)} ${(60 + Math.sin(a) * r).toFixed(1)}`;
  return `M${p(r1)} L${p(r2)}`;
}).join(' ');

const STICKERS = {
  coconut: { label: '椰子水', svg: svgWrap(`
    <path d="M92 56 C100 40 110 42 114 32 C102 30 94 40 92 56 Z" fill="#9fcb8f"/>
    <path d="M22 58 C22 90 40 108 60 108 C80 108 98 90 98 58 Z" fill="#a4714a"/>
    <path d="M34 76 l6 4 M46 92 l6 3 M72 92 l6 -3 M84 74 l5 -4 M58 84 l2 5" fill="none" stroke-width="2.4"/>
    <ellipse cx="60" cy="58" rx="38" ry="10" fill="#fffaf0"/>
    <ellipse cx="60" cy="58" rx="27" ry="6" fill="#e6f1dc"/>
    <path d="M66 60 L78 16 L90 12" fill="none"/>
    <path d="M70 46 l3 -11 M74 31 l2 -8" fill="none" stroke="#e98a86" stroke-width="2.6"/>
    <circle cx="28" cy="50" r="5" fill="#f4a3a8"/><circle cx="20" cy="54" r="5" fill="#f4a3a8"/>
    <circle cx="24" cy="44" r="5" fill="#f4a3a8"/><circle cx="25" cy="50" r="2.2" fill="#f6d36b" stroke-width="2"/>`) },

  ointment: { label: '药膏', svg: svgWrap(`
    <g transform="rotate(-24 60 60)">
      <path d="M18 42 L80 40 Q92 41 94 52 L94 68 Q92 79 80 80 L18 78 Z" fill="#fbfbf7"/>
      <rect x="8" y="40" width="12" height="40" rx="2" fill="#dcdcd4"/>
      <path d="M12 44 v32 M16 44 v32" fill="none" stroke-width="2"/>
      <rect x="94" y="53" width="6" height="14" fill="#dcdcd4"/>
      <rect x="100" y="48" width="16" height="24" rx="4" fill="#e7816f"/>
      <path d="M105 52 v16 M110 52 v16" fill="none" stroke-width="2"/>
      <rect x="32" y="48" width="44" height="24" rx="5" fill="#bfe1e5"/>
      <path d="M54 54 v12 M48 60 h12" fill="none" stroke="#e7816f" stroke-width="4"/>
    </g>
    <path d="M86 96 v10 M81 101 h10 M24 22 v8 M20 26 h8" fill="none" stroke-width="2.4"/>`) },

  brt: { label: 'BRT 公交', svg: svgWrap(`
    <path d="M6 100 H114" fill="none" stroke-width="2.4" stroke-dasharray="8 7"/>
    <path d="M10 42 Q10 30 22 30 H100 Q112 30 112 44 V84 H10 Z" fill="#e7816f"/>
    <rect x="34" y="22" width="34" height="9" rx="3" fill="#fffaf0" stroke-width="2.4"/>
    <rect x="17" y="38" width="15" height="17" rx="3" fill="#dff0f4"/>
    <rect x="37" y="38" width="15" height="17" rx="3" fill="#dff0f4"/>
    <rect x="57" y="38" width="15" height="17" rx="3" fill="#dff0f4"/>
    <rect x="77" y="38" width="13" height="40" rx="2" fill="#dff0f4"/>
    <path d="M83.5 38 V78" fill="none" stroke-width="2"/>
    <path d="M95 38 H106 Q110 38 110 44 V60 H95 Z" fill="#dff0f4"/>
    <path d="M10 62 H76" fill="none" stroke="#fffaf0" stroke-width="4"/>
    <text x="20" y="79" font-family="Arial, Helvetica, sans-serif" font-size="11" font-weight="700" fill="#fffaf0" stroke="none" letter-spacing="1">BRT</text>
    <circle cx="107" cy="74" r="2.8" fill="#f6d36b" stroke-width="2"/>
    <circle cx="30" cy="86" r="9" fill="${LINE}"/><circle cx="30" cy="86" r="3.5" fill="#cdd3d8" stroke="none"/>
    <circle cx="94" cy="86" r="9" fill="${LINE}"/><circle cx="94" cy="86" r="3.5" fill="#cdd3d8" stroke="none"/>`) },

  hotpot: { label: '火锅', svg: svgWrap(`
    <path d="M42 30 c-6 -6 6 -10 0 -18 M60 26 c-6 -6 6 -10 0 -18 M78 30 c-6 -6 6 -10 0 -18" fill="none" stroke-width="2.6"/>
    <path d="M40 100 L34 110 H86 L80 100" fill="#9aa0a6"/>
    <path d="M16 58 C16 86 34 102 60 102 C86 102 104 86 104 58 Z" fill="#cdd3d8"/>
    <path d="M16 62 h-9 v9 h11 M104 62 h9 v9 h-11" fill="none"/>
    <ellipse cx="60" cy="58" rx="44" ry="12" fill="#e2533f"/>
    <path d="M60 46 A44 12 0 0 1 60 70 C50 64 70 52 60 46 Z" fill="#f5e4b5"/>
    <circle cx="36" cy="58" r="2.5" fill="#fff3d6" stroke-width="2"/><circle cx="46" cy="62" r="2.5" fill="#fff3d6" stroke-width="2"/>
    <path d="M40 54 l6 -2" fill="none" stroke="#8b2a1d" stroke-width="2.4"/>
    <path d="M76 56 l6 4 M86 60 l4 -4" fill="none" stroke="#6f9e5c"/>
    <path d="M30 84 q30 10 60 0" fill="none" stroke-width="2.2"/>
    <path d="M100 14 L70 60 M108 18 L76 60" fill="none" stroke="#a4714a" stroke-width="3.4"/>`) },

  pen: { label: '笔', svg: svgWrap(`
    <path d="M30 106 q8 -8 16 0 t16 0 t16 0" fill="none" stroke="#3d6b8c" stroke-width="2.6"/>
    <g transform="rotate(40 60 58)">
      <rect x="48" y="4" width="24" height="64" rx="9" fill="#7aa7d6"/>
      <rect x="65" y="10" width="5" height="32" rx="2.5" fill="#f6d36b" stroke-width="2"/>
      <rect x="48" y="58" width="24" height="9" fill="#f6d36b"/>
      <path d="M50 67 H70 L66 86 H54 Z" fill="${LINE}"/>
      <path d="M54 86 H66 L60 108 Z" fill="#f6d36b"/>
      <path d="M60 92 V102" fill="none" stroke-width="2"/>
    </g>`) },

  claude: { label: 'Claude', svg: svgWrap(`
    <rect x="12" y="12" width="96" height="96" rx="28" fill="#f6efe4"/>
    <path d="${claudeRays}" fill="none" stroke="#d97757" stroke-width="8"/>
    <circle cx="60" cy="60" r="7" fill="#d97757" stroke="none"/>`) },
};

const STICKER_MIN = 30;
const STICKER_MAX = 600;
const STICKER_DEFAULT = 150;

// 元素的宽高：文字块的高度由内容决定，拖动边界用渲染后的实际高度
const elWidth = (item) => (item.type === 'text' ? item.w : item.size);
const elHeight = (item) => (item.type === 'text' ? (elNodes.get(item.id)?.offsetHeight || 40) : item.size);

// 贴纸和印章统一取“名字 + SVG”，找不到素材时返回 null
function stickerInfo(item) {
  if (item.type === 'stamp') return { label: `${STAMP_STYLES[item.style] || '邮票'}印章`, svg: stampSvg(item) };
  return STICKERS[item.kind] || null;
}

function applyStickerStyle(node, item) {
  node.style.left = `${item.x}px`;
  node.style.top = `${item.y}px`;
  node.style.width = node.style.height = `${item.size}px`;
  node.style.transform = `rotate(${item.rot || 0}deg)`;
  const img = node.querySelector('img');
  if (img) {
    img.style.transform = item.flip ? 'scaleX(-1)' : '';   // 水平翻转只翻图片，拖柄不跟着翻
    img.style.opacity = item.opacity ?? 1;                 // 透明度也只作用在图片上
  }
  if (item.id === selectedId) positionToolbar();
}

/* ---------- 26. 侧边栏素材库 ----------
   素材分两部分：
   · 常用：上面手绘的 6 张（椰子水、药膏、BRT 公交、火锅、笔、Claude）
   · Fluent Emoji：stickers/fluent-stickers.js 里的 120 多张免费素材（MIT 许可）
   按分类浏览，也可以搜索中文名或英文名；点击添加，或直接拖到纸上。 */
for (const k of Object.keys(STICKERS)) { STICKERS[k].cat ||= 'mine'; STICKERS[k].set = 'mine'; }
for (const s of window.FLUENT_STICKERS || []) STICKERS[s.kind] = { ...s, set: 'fluent' };     // 扁平风（MIT）
for (const s of window.OPENMOJI_STICKERS || []) STICKERS[s.kind] = { ...s, set: 'openmoji' }; // 手绘线条风（CC BY-SA 4.0）

/* AI 手绘素材（ai-assets/ai-stickers.js，88SI 接口用 gpt-image-2.5-flare 生成）
   图片是 WebP，用一层极简 SVG 包起来：这样它和其他贴纸一样是“SVG 文本”，
   显示、拖动、缩放、导出、嵌进印章的代码都不用改。 */
const rasterSvg = (src, w = 512, h = 512) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}">`
  + `<image href="${src}" xlink:href="${src}" width="${w}" height="${h}"/></svg>`;
for (const s of window.AI_ASSETS?.stickers || []) {
  STICKERS[s.kind] = { kind: s.kind, cat: s.cat, label: s.label, en: s.en, svg: rasterSvg(s.src), set: 'ai' };
}
for (const [name, src] of Object.entries(window.AI_ASSETS?.icons || {})) {
  STICKERS[`ai-icon-${name}`] = { label: name, svg: rasterSvg(src, 256, 256), set: 'ai', hidden: true };
}
/* ins 奶油极简风素材（ai-assets/ins-assets.js）：现在的主力素材。
   旧的 AI 手绘贴纸不再在素材库里显示（hidden），但仍保留，旧手账页面上贴过的照样能显示；
   印章和天气/心情按钮的小图标、印章边框都换成奶油风（同名覆盖）。 */
const INS = window.INS_ASSETS;
if (INS) {
  for (const s of Object.values(STICKERS)) if (s.set === 'ai') s.hidden = true;
  for (const s of INS.stickers) {
    STICKERS[s.kind] = { kind: s.kind, cat: s.cat, label: s.label, en: s.en, svg: rasterSvg(s.src), set: 'ins' };
  }
  for (const [name, src] of Object.entries(INS.icons || {})) {
    STICKERS[`ai-icon-${name}`] = { label: name, svg: rasterSvg(src, 256, 256), set: 'ins', hidden: true };
  }
  for (const it of INS.iconStickers || []) {
    const src = INS.icons[it.name];
    if (src) STICKERS[`ins-${it.name}`] = { kind: `ins-${it.name}`, cat: it.cat, label: it.label, en: it.name.replace('-', ' '), svg: rasterSvg(src, 256, 256), set: 'ins' };
  }
  // 扁平和线条两套贴纸统一换成奶油风：素材库里不再显示，但旧页面上贴过的照常显示
  // 最早手绘的 6 张（椰子水、药膏……）也已有奶油风版本，一并收起，素材库只留一种画风
  for (const s of Object.values(STICKERS)) if (['fluent', 'openmoji', 'mine'].includes(s.set)) s.hidden = true;
}
// 另外 4 种 ins 风（ai-assets/ins-styles.js）：韩系蜡笔、复古拼贴、莫兰迪水彩、黑白线稿
// 随机混搭素材（ai-assets/ins-mix.js）：每个元素只画一张，按元素挑了最合适的风格，归到对应风格里
// 圣诞节像素风贴纸（ai-assets/xmas-pixel.js）：风格“像素”，分类“节日”
// 日系昭和、欧式古董、水墨写意（ai-assets/world-styles.js）
for (const s of [...(window.INS_STYLES?.stickers || []), ...(window.INS_MIX?.stickers || []), ...(window.XMAS_PIXEL?.stickers || []), ...(window.WORLD_STYLES?.stickers || [])]) {
  STICKERS[s.kind] = { kind: s.kind, cat: s.cat, label: s.label, en: s.en, svg: rasterSvg(s.src, 400, 400), set: s.set };
}
const INS_STYLE_NAMES = { korean: '韩系蜡笔', vintage: '复古拼贴', watercolor: '莫兰迪水彩', line: '黑白线稿', pixel: '像素', showa: '日系昭和', antique: '欧式古董', ink: '水墨写意' };
const aiIcon = (type, key) => (STICKERS[`ai-icon-${type}-${key}`] ? `ai-icon-${type}-${key}` : null);

// 素材风格：默认只看 ins 奶油风，也可以切到扁平、线条或全部
const STICKER_SETS = INS
  ? {                                         // ins 风格切换：奶油 + 另外几种 + 全部
      ins: '奶油',
      ...Object.fromEntries(Object.entries(INS_STYLE_NAMES).filter(([k]) => Object.values(STICKERS).some((s) => s.set === k))),
      ...(window.INS_STYLES ? { all: '全部' } : {}),
    }
  : window.AI_ASSETS
    ? { all: '全部', ai: 'AI 手绘', fluent: '扁平', openmoji: '线条' }
    : { all: '全部风格', fluent: '扁平', openmoji: '手绘线条' };
let stickerSet = INS ? 'ins' : 'all';

const STICKER_CATS = {
  any: '全部',
  upload: '我的上传',
  mine: '常用', food: '美食', daily: '日常', travel: '出行', nature: '自然', mood: '表情', deco: '装饰',
  ...(INS ? { phrase: '短句' } : {}),
  ...(window.INS_MIX ? { tape: '胶带', frame: '边框', date: '日期' } : {}),
  ...(window.XMAS_PIXEL ? { xmas: '节日' } : {}),
};
let stickerCat = 'any';
let stickerQuery = '';

// SVG 文本 → 可以给 <img> 用的 data URL（做了缓存，同一张贴纸只转换一次）
const svgUrlCache = new Map();
function svgDataUrl(svg) {
  let url = svgUrlCache.get(svg);
  if (!url) {
    url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    if (svgUrlCache.size > 400) svgUrlCache.clear();
    svgUrlCache.set(svg, url);
  }
  return url;
}

// 风格表上每种风格的代表小图（“全部”放四张）和张数
const STYLE_PICS = { ins: 'ins-latte', korean: 'ins-korean-bunny', vintage: 'ins-vintage-film-camera', watercolor: 'ins-watercolor-tulips', line: 'ins-line-cat', pixel: 'xmas-santa', showa: 'showa-daruma', antique: 'antique-pocket-watch', ink: 'ink-koi' };
const stylePic = (set) => {
  const pick = (k) => STICKERS[STYLE_PICS[k]] || Object.values(STICKERS).find((s) => s.set === k && !s.hidden);
  const list = (set === 'all' ? ['vintage', 'korean', 'showa', 'ink'] : [set]).map(pick).filter(Boolean);
  return `<span class="sty-pic${list.length > 1 ? ' multi' : ''}">${list.map((s) => `<img src="${svgDataUrl(s.svg)}" alt="">`).join('')}</span>`;
};
let gridWatcher = null;   // 盯着哪些贴纸滚到了附近
const styleCount = (set) => Object.values(STICKERS).filter((s) => !s.hidden && (set === 'all' || s.set === set)).length;

function renderStickerLibrary() {
  // 当前风格里每个分类有几张：空的分类不显示；当前分类是空的就自动跳到第一个有贴纸的分类
  const inSet = (st) => !st.hidden && (stickerSet === 'all' || st.set === 'mine' || st.set === stickerSet);
  const catCount = {};
  for (const st of Object.values(STICKERS)) if (inSet(st)) { catCount[st.cat] = (catCount[st.cat] || 0) + 1; catCount.any = (catCount.any || 0) + 1; }
  if (!catCount[stickerCat]) stickerCat = Object.keys(STICKER_CATS).find((k) => catCount[k]) || stickerCat;

  // 分类标签
  const tabs = $('#stickerTabs');
  const tabsX = tabs.scrollLeft;
  tabs.innerHTML = '';
  for (const [key, label] of Object.entries(STICKER_CATS)) {
    if (!catCount[key]) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-tab';
    b.textContent = label;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(!stickerQuery && stickerCat === key));
    b.addEventListener('click', () => {
      stickerCat = key;
      stickerQuery = '';
      $('#stickerSearch').value = '';
      renderStickerLibrary();
    });
    tabs.appendChild(b);
  }

  // 贴纸格子：有搜索词时不分分类地搜当前风格，当前风格没有就搜其他风格；没有搜索词时显示当前分类
  const q = stickerQuery.trim().toLowerCase();
  const setOk = (s) => stickerSet === 'all' || s.set === 'mine' || s.set === stickerSet;
  // 拿铁、冰美式这些名字里没有“咖啡”二字，搜“咖啡 / coffee”时也要能找到
  const matches = ([kind, s]) => {
    let text = `${s.label}\n${s.en || ''}`.toLowerCase();
    if (/咖啡|拿铁|冰美式|coffee/.test(text)) text += '\n咖啡\ncoffee';
    return text.includes(q) || kind.includes(q);
  };
  const shown = Object.entries(STICKERS).filter(([, s]) => !s.hidden);
  let list = shown.filter((e) => setOk(e[1]) && (q ? matches(e) : stickerCat === 'any' || e[1].cat === stickerCat));
  const fromOtherSets = q && !list.length;
  if (fromOtherSets) list = shown.filter(matches);
  const rank = (x) => ({ ins: 0, korean: 1, vintage: 2, watercolor: 3, line: 4, ai: 5 }[x.set] ?? 6);
  list.sort((a, b) => rank(a[1]) - rank(b[1]));   // ins 奶油风排在最前面

  // 风格切换按钮
  const setBox = $('#stickerSets');
  const setsX = setBox.scrollLeft;
  setBox.innerHTML = '';

  for (const [key, label] of Object.entries(STICKER_SETS)) {
    const b = document.createElement('button');
    b.type = 'button';
    // 像书后的索引：小图、名字、点线、张数。张数用 CSS 显示（data-n），按钮文字仍然只有风格名
    b.className = 'sty';
    b.innerHTML = stylePic(key);
    b.append(Object.assign(document.createElement('span'), { className: 'sty-n', textContent: label }));
    b.dataset.n = styleCount(key);
    b.setAttribute('aria-label', `${label}，${styleCount(key)} 张`);
    b.setAttribute('aria-pressed', String(stickerSet === key));
    b.addEventListener('click', () => { stickerSet = key; renderStickerLibrary(); });
    setBox.appendChild(b);
  }
  // 手机上风格和分类各是一行，可以左右滑：重画后回到原来的位置，选中的那个要看得见
  for (const [row, x] of [[setBox, setsX], [tabs, tabsX]]) {
    row.scrollLeft = x;
    const on = row.querySelector('[aria-pressed="true"], [aria-selected="true"]');
    if (!on || row.scrollWidth <= row.clientWidth) continue;
    const a = on.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (a.left < r.left || a.right > r.right) row.scrollLeft += a.left + a.width / 2 - (r.left + r.width / 2);
  }
  // 收起风格表时，这一行写着当前风格
  $('#styleNow').innerHTML = `${stylePic(stickerSet)}<b>${STICKER_SETS[stickerSet]}</b><i>${styleCount(stickerSet)}</i>`;

  const grid = $('#stickerGrid');
  grid.innerHTML = '';
  grid.scrollTop = 0;
  if (fromOtherSets && list.length) {
    const note = document.createElement('p');
    note.className = 'lib-note';
    note.textContent = '当前风格没有，以下来自其他风格';
    grid.appendChild(note);
  }
  // 张数多的时候（“全部”有五百多张），图案滚到附近才画出来，手机上换风格不卡
  gridWatcher?.disconnect();
  gridWatcher = list.length > 120 ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { gridWatcher.unobserve(e.target); e.target.src = svgDataUrl(STICKERS[e.target.dataset.kind]?.svg || ''); }
  }, { root: grid, rootMargin: '500px 0px' }) : null;
  for (const [kind, s] of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sticker-btn' + (s.cat === 'tape' || /washi|divider/.test(kind) ? ' is-wide' : '');
    btn.draggable = true;
    btn.title = `${s.label}：点击添加，或拖到纸上`;
    btn.setAttribute('aria-label', `添加贴纸：${s.label}`);
    const img = new Image();
    if (gridWatcher) { img.dataset.kind = kind; gridWatcher.observe(img); } else img.src = svgDataUrl(s.svg);
    img.alt = '';
    img.draggable = false;
    const name = document.createElement('span');
    setUserText(name, s.label);
    btn.append(img, name);
    btn.addEventListener('click', () => addSticker(kind));
    btn.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-sticker', kind);
      e.dataTransfer.setData('text/plain', s.label);
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setDragImage(img, 24, 24);
    });
    if (s.user) {                                  // 自己上传的：右上角可以删除
      const wrap = document.createElement('div');
      wrap.className = 'user-sticker';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'bg-del';
      del.textContent = '×';
      del.title = '从素材库删除';
      del.setAttribute('aria-label', `删除贴纸 ${s.label}`);
      del.addEventListener('click', () => deleteUserSticker(kind));
      wrap.append(btn, del);
      grid.appendChild(wrap);
    } else {
      grid.appendChild(btn);
    }
  }
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'lib-note';
    p.textContent = `没有找到“${stickerQuery.trim()}”，换个词试试，比如 咖啡、bus、heart`;
    grid.appendChild(p);
  }
  $('#stickerCount').textContent = `共 ${Object.values(STICKERS).filter((s) => !s.hidden).length} 张`;
}

$('#stickerSearch').addEventListener('input', (e) => {
  stickerQuery = e.target.value;
  renderStickerLibrary();
});

/* 拖到纸上：在画布区域接收拖放，松手的位置就是贴纸中心 */
const viewportEl = $('#canvasViewport');
viewportEl.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('text/x-sticker')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  page.classList.add('is-drop-target');
});
viewportEl.addEventListener('dragleave', (e) => {
  if (!viewportEl.contains(e.relatedTarget)) page.classList.remove('is-drop-target');
});
viewportEl.addEventListener('drop', (e) => {
  page.classList.remove('is-drop-target');
  const kind = e.dataTransfer.getData('text/x-sticker');
  if (!kind || !STICKERS[kind]) return;
  e.preventDefault();
  const r = page.getBoundingClientRect();
  addSticker(kind, (e.clientX - r.left) / scale, (e.clientY - r.top) / scale);
});

/* ---------- 27. 把贴纸放到画布上 ----------
   给了位置（拖放）就以那里为中心；没给（点击）就放在纸张中间偏下、随机错开一点，
   带一点随机小角度，更像真的贴上去的。 */
function addSticker(kind, cx, cy) {
  if (editingId) finishEdit();
  const j = current();
  const size = STICKER_DEFAULT;
  // 点击添加时整张都要落在纸里（书签这类窄纸，随机错开的距离会超出纸边）；四周留 12px，转一点角度也不出界
  const inside = (c, len) => clamp(c, size / 2 + 12, Math.max(size / 2 + 12, len - size / 2 - 12));
  let centerX = cx ?? inside(PAGE_W / 2 + (Math.random() - 0.5) * 260, PAGE_W);
  let centerY = cy ?? inside(PAGE_H * 0.58 + (Math.random() - 0.5) * 220, PAGE_H);
  // 手机上会接着贴好几张：和已有的贴纸重叠就换个地方再试，实在没空位就用离得最远的那个
  const others = j.elements.filter((e) => e.type !== 'text').map((e) => [e.x + e.size / 2, e.y + e.size / 2]);
  if (cx == null && isNarrow() && others.length) {
    const gap = (x, y) => Math.min(...others.map(([a, b]) => Math.hypot(a - x, b - y)));
    const spot = (len, from) => { const lo = Math.max(size / 2 + 40, len * from), hi = len - size / 2 - 40; return hi > lo ? lo + Math.random() * (hi - lo) : len / 2; };
    for (let i = 0; i < 60 && gap(centerX, centerY) < size * 1.35; i++) {
      const x = spot(PAGE_W, 0), y = spot(PAGE_H, 0.25);
      if (gap(x, y) > gap(centerX, centerY)) { centerX = x; centerY = y; }
    }
  }
  const item = {
    id: uid(),
    type: 'sticker',
    kind,
    size,
    x: Math.round(clamp(centerX - size / 2, 40 - size, PAGE_W - 40)),
    y: Math.round(clamp(centerY - size / 2, 40 - size, PAGE_H - 40)),
    rot: Math.round((Math.random() - 0.5) * 16),
  };
  j.elements.push(item);
  commit(j);
  selectedId = item.id;
  renderElements();
  renderInspector();
  // 手机上半屏面板不收起：上半屏一直看得见纸，可以接着贴下一张
  toast(`已添加「${STICKERS[kind].label}」${isNarrow() ? '，可以继续添加' : '：拖动移动，拖四个角缩放，拖顶部圆点旋转'}`);
}

/* ---------- 28. 贴纸的属性面板：大小、角度、删除 ---------- */
let stampOptsOpen = false;   // 印章的样式选项是不是展开着
function buildStickerInspector(item) {
  inspectorBody.innerHTML = `
    <header class="p-h"><span id="insStickerPreview" class="p-pic"></span>
      <div class="p-t"><b id="insStickerName" class="user-text"></b><span id="insStickerSub"></span></div></header>
    <div class="p-ss">
      <label class="p-s">${ico('size')}<span class="p-n">大小</span><input id="insStickerSize" type="range" min="${STICKER_MIN}" max="${STICKER_MAX}" step="2" aria-label="大小"><output id="insStickerSizeOut"></output></label>
      <label class="p-s">${ico('opacity')}<span class="p-n">透明度</span><input id="insOpacity" type="range" min="10" max="100" step="1" aria-label="透明度"><output id="insOpacityOut"></output></label>
      <div id="insRotSlot"></div>
    </div>`;

  const s = stickerInfo(item);
  $('#insStickerPreview').innerHTML = `<img src="${svgDataUrl(s.svg)}" alt="">`;
  setUserText($('#insStickerName'), s.label);
  $('#insStickerSub').textContent = item.type === 'stamp' ? '日期天气印章'
    : s.user ? '我的上传' : STICKER_SETS[s.set] && s.set !== 'all' ? `${STICKER_SETS[s.set]}风格` : '旧版贴纸';

  const update = (patch) => {
    Object.assign(item, patch);
    const node = elNodes.get(item.id);
    if (node) applyStickerStyle(node, item);   // 只改样式，不重建节点
    commit(current(), { group: `style:${item.id}:${Object.keys(patch).join(',')}` });
  };

  const size = $('#insStickerSize');
  syncStickerSlider(item);
  size.addEventListener('input', () => {
    $('#insStickerSizeOut').textContent = `${size.value}px`;
    update({ size: +size.value });
  });

  // 透明度：10%–100%，拖动时纸上实时变化；连续拖算一步撤销
  const op = $('#insOpacity');
  const showOp = () => { const v = Math.round((item.opacity ?? 1) * 100); op.value = v; $('#insOpacityOut').textContent = `${v}%`; paintRange(op); };
  showOp();
  op.addEventListener('input', () => { update({ opacity: +op.value / 100 }); showOp(); });
  if (item.locked) op.disabled = true;

  $('#insRotSlot').replaceWith(buildRotateControl(item, (patch) => { update(patch); positionToolbar(); }));
  // 选中的是印章：可以直接改样式、底色、线稿、做旧、颜色、天气
  if (item.type === 'stamp') {
    // 样式、天气、颜色收在一行里，点开才展开，平时不占贴纸的地方；这次打开后一直记着
    const box = document.createElement('details');
    box.className = 'p-stamp';
    box.open = stampOptsOpen;
    box.innerHTML = `<summary>换天气、样式、底色、做旧、颜色${ico('chev')}</summary>`;
    box.addEventListener('toggle', () => { stampOptsOpen = box.open; });
    inspectorBody.appendChild(box);
    const weatherRow = document.createElement('div');
    weatherRow.className = 'wx';
    const refreshStamp = () => {
      const node = elNodes.get(item.id);
      const url = svgDataUrl(stampSvg(item));
      if (node) node.querySelector('img').src = url;
      $('#insStickerPreview img').src = url;
    };
    const drawWeather = () => {
      weatherRow.innerHTML = '';
      for (const [key, w] of Object.entries(WEATHER)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'weather-btn';
        b.title = w.label;
        b.setAttribute('aria-pressed', String(item.weather === key));
        b.append(iconImg(w.aiIcon || w.icon, 20), w.label);
        b.addEventListener('click', () => {
          if (item.locked) return;
          item.weather = key;
          commit(current(), { group: `stamp:${item.id}` });
          refreshStamp();
          drawWeather();
          rerenderControls();
        });
        weatherRow.appendChild(b);
      }
    };
    const controls = document.createElement('div');
    controls.className = 'stack';
    const rerenderControls = buildStampControls(controls, () => item, (patch) => {
      if (item.locked) { toast('这个印章已固定，先解除才能修改'); return; }
      Object.assign(item, patch);
      commit();
      refreshStamp();
    });
    drawWeather();
    box.append(weatherRow, controls);
  }

  // 固定了的贴纸：大小、角度都不能改
  if (item.locked) {
    inspectorBody.querySelectorAll('input[type="range"], input[type="number"], [data-rot]').forEach((el) => { el.disabled = true; });
  }
  appendArrangeControls(item);   // 第 4 步：图层顺序、复制
}

// 用鼠标旋转时，同步右侧的角度滑块
function syncRotSlider(item) {
  const rot = $('#insRot');
  if (!rot || selectedId !== item.id) return;
  rot.value = item.rot || 0;
  paintRange(rot);
  const num = $('#insRotNum');
  if (num) num.value = item.rot || 0;
}

// 拖四角缩放时，同步右侧的大小滑块
function syncStickerSlider(item) {
  const size = $('#insStickerSize');
  if (!size || selectedId !== item.id) return;
  size.value = item.size;
  $('#insStickerSizeOut').textContent = `${item.size}px`;
  paintRange(size);
}

// 风格表收起 / 展开，记住上次的选择；窗口很矮又没选过时先收起，把地方留给贴纸
const STYLES_KEY = 'littledays.stylesCollapsed';
function setStylesCollapsed(collapsed, save = true) {
  document.body.classList.toggle('styles-collapsed', collapsed);
  $('#styleToggle').setAttribute('aria-expanded', String(!collapsed));
  $('#styleToggle').title = collapsed ? '展开风格表，换一种风格' : '收起风格表，多看几张贴纸';
  $('#styleToggleText').textContent = collapsed ? '展开风格' : '收起风格';
  if (save) try { localStorage.setItem(STYLES_KEY, collapsed ? '1' : '0'); } catch (e) { /* 存不了也没关系 */ }
}
$('#styleToggle').addEventListener('click', () => setStylesCollapsed(!document.body.classList.contains('styles-collapsed')));
setStylesCollapsed((() => { try { const v = localStorage.getItem(STYLES_KEY); return v ? v === '1' : window.innerHeight < 780; } catch (e) { return false; } })(), false);

renderStickerLibrary();

/* ============================================================
   第 4 步：画布功能 —— 撤销 / 重做、清空当前页、图层顺序、复制
   ============================================================ */

/* ---------- 29. 撤销历史 ----------
   思路：每本手账各有一个“快照栈”。快照就是 elements 数组的 JSON 字符串。
   每次 commit() 时：
     · 和上一次的状态比，没变化 → 什么都不记
     · 有变化，且和上一步属于同一组（group 相同，比如同一次打字）→ 合并，不新增一步
     · 否则 → 把“改之前的状态”压进撤销栈
     · 新状态和栈顶一样（等于刚好改回去了，比如新建的空文字块又被自动删掉）→ 弹出栈顶，抵消
   历史只保存在内存里：刷新页面后撤销记录清空，但手账内容本身已经存在 localStorage 里。 */
const HISTORY_LIMIT = 100;
const hist = {
  undo: {},     // 手账 id → 撤销栈（快照数组）
  redo: {},     // 手账 id → 重做栈
  last: {},     // 手账 id → 最近一次保存后的快照
  group: {},    // 手账 id → 上一次变更的分组名
};
const snap = (j) => JSON.stringify(j.elements);

function ensureHistory(j) {
  if (!(j.id in hist.last)) {
    hist.undo[j.id] = [];
    hist.redo[j.id] = [];
    hist.last[j.id] = snap(j);
    hist.group[j.id] = null;
  }
}

function resetAllHistory() {
  hist.undo = {}; hist.redo = {}; hist.last = {}; hist.group = {};
}

function recordHistory(j, group = null) {
  ensureHistory(j);
  const now = snap(j);
  const before = hist.last[j.id];
  if (now === before) {                 // 只改了标题之类，元素没变
    if (!group) hist.group[j.id] = null;
    return;
  }
  const stack = hist.undo[j.id];
  if (group && group === hist.group[j.id]) {
    // 同一组连续操作：不新增步骤，撤销时一次回到这组操作之前
  } else if (stack.length && stack[stack.length - 1] === now) {
    stack.pop();                        // 改回了上一步的样子，两步互相抵消
  } else {
    stack.push(before);
    if (stack.length > HISTORY_LIMIT) stack.shift();
  }
  hist.redo[j.id] = [];                 // 有了新操作，之前撤销掉的就不能再重做了
  hist.last[j.id] = now;
  hist.group[j.id] = group;
  updateHistoryButtons();
}

function restoreSnapshot(j, s) {
  j.elements = JSON.parse(s);
  hist.last[j.id] = s;
  hist.group[j.id] = null;
  j.updatedAt = Date.now();
  Store.save(data);
  renderElements();                     // 选中的元素如果已不存在，会自动取消选中
  renderInspector();
  updateHistoryButtons();
}

function undo() {
  if (editingId) finishEdit();
  const j = current();
  ensureHistory(j);
  const stack = hist.undo[j.id];
  if (!stack.length) { toast('没有可以撤销的操作'); return; }
  hist.redo[j.id].push(hist.last[j.id]);
  restoreSnapshot(j, stack.pop());
  toast('已撤销');
}

function redo() {
  if (editingId) finishEdit();
  const j = current();
  ensureHistory(j);
  const stack = hist.redo[j.id];
  if (!stack.length) { toast('没有可以重做的操作'); return; }
  hist.undo[j.id].push(hist.last[j.id]);
  restoreSnapshot(j, stack.pop());
  toast('已重做');
}

const undoBtn = $('#undoBtn');
const redoBtn = $('#redoBtn');
function updateHistoryButtons() {
  const j = current();
  undoBtn.disabled = !(hist.undo[j.id]?.length);
  redoBtn.disabled = !(hist.redo[j.id]?.length);
}
undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

/* ---------- 30. 撤销 / 重做快捷键 ----------
   Ctrl/⌘ + Z 撤销；Ctrl/⌘ + Shift + Z 或 Ctrl + Y 重做。
   光标在输入框里时不拦截，交给浏览器自己撤销输入的文字。 */
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (!modal.classList.contains('hidden')) return;
  if (!$('#exportModal').classList.contains('hidden')) return;   // 导出弹窗打开时不改画布
  const key = e.key.toLowerCase();
  if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); redo(); }
});

/* ---------- 31. 清空当前页 ----------
   先用第 1 步做的确认弹窗问一下；清空也会记进撤销历史，清错了可以撤销。 */
async function clearPage() {
  if (editingId) finishEdit();
  const j = current();
  if (!j.elements.length) { toast('这一页已经是空的'); return; }
  const ok = await confirmDialog({
    title: '清空这一页？',
    text: `「${j.title}」上的 ${j.elements.length} 个文字块和贴纸会被移除，标题会保留。清空后可以点“撤销”找回。`,
    okText: '清空',
  });
  if (!ok) return;
  j.elements = [];
  selectedId = null;
  commit(j);
  renderElements();
  renderInspector();
  toast('已清空，可撤销');
}
$('#clearBtn').addEventListener('click', clearPage);

/* ---------- 32. 图层顺序与复制 ----------
   elements 数组的顺序就是叠放顺序：越靠后画得越晚，越在上面。 */
function arrange(id, where) {
  const arr = current().elements;
  const i = arr.findIndex((e) => e.id === id);
  if (i < 0) return;
  const [item] = arr.splice(i, 1);
  const to = { top: arr.length, bottom: 0, up: Math.min(arr.length, i + 1), down: Math.max(0, i - 1) }[where];
  arr.splice(to, 0, item);
  commit();
  renderElements();
  renderInspector();
}

function duplicate(id) {
  const j = current();
  const src = j.elements.find((e) => e.id === id);
  if (!src) return;
  const copy = { ...src, id: uid(), x: src.x + 24, y: src.y + 24, locked: false };   // 复制出来的不带“固定”
  j.elements.push(copy);                 // 放在最上层
  selectedId = copy.id;
  commit(j);
  renderElements();
  renderInspector();
  toast('已复制一份');
}

// 文字块和贴纸的属性面板底部都会加上这一组按钮
function appendArrangeControls(item) {   // 外框带 arrange-box：固定后这块仍可操作
  const arr = current().elements;
  const i = arr.findIndex((e) => e.id === item.id);
  const isTop = i === arr.length - 1;
  const isBottom = i === 0;

  const box = document.createElement('div');
  box.className = 'arrange-box';
  const btn = (attr, icon, text, title = '', cls = '') => `<button type="button" class="p-b ${cls}" ${attr} title="${title}">${ico(icon)}<span>${text}</span></button>`;
  box.innerHTML = `
    <div class="p-main">
      ${item.type === 'text' ? btn('id="insEdit"', 'edit', '改字', '也可以双击文字') : ''}
      ${btn('data-dup', 'copy', '复制', '复制一份（Ctrl/⌘+D）')}
      ${item.type === 'text' ? '' : btn('data-flip', 'flip', '翻转', '水平翻转', item.flip ? 'on' : '')}
      ${btn('data-lock', 'lock', item.locked ? '解除' : '固定', item.locked ? '解除固定' : '固定位置，防止误拖（Ctrl/⌘+L）', item.locked ? 'on' : '')}
      ${btn('id="insDelete"', 'trash', '删除', '删除（Delete）', 'danger')}
    </div>
    <div class="p-lay" role="group" aria-label="图层"><span class="p-lab">图层 ${i + 1}/${arr.length}</span>
      ${btn('data-where="bottom"', 'bottom', '置底', '放到最下面')}${btn('data-where="down"', 'down', '下移', '往下一层')}${btn('data-where="up"', 'up', '上移', '往上一层')}${btn('data-where="top"', 'top', '置顶', '放到最上面')}
    </div>`;
  box.querySelector('#insEdit')?.addEventListener('click', () => startEdit(item.id));
  box.querySelector('#insDelete').addEventListener('click', () => elementAction('del', item.id));
  box.querySelectorAll('[data-where]').forEach((b) => {
    const w = b.dataset.where;
    const atTop = (w === 'top' || w === 'up') && isTop;
    const atBottom = (w === 'bottom' || w === 'down') && isBottom;
    b.disabled = atTop || atBottom;
    // 按钮变灰时说明原因，不会被误认为坏了
    if (atTop) b.title = '已经在最上层了';
    if (atBottom) b.title = '已经在最下层了';
    b.addEventListener('click', () => arrange(item.id, w));
  });
  box.querySelector('[data-dup]').addEventListener('click', () => duplicate(item.id));
  box.querySelector('[data-flip]')?.addEventListener('click', () => elementAction('flip', item.id));
  box.querySelector('[data-lock]').addEventListener('click', () => elementAction('lock', item.id));
  inspectorBody.appendChild(box);
}

/* ============================================================
   第 5 步：导出图片 —— 把手账页画到 <canvas> 上，再存成 PNG / JPG
   ============================================================
   思路：不截屏，而是按数据重新画一遍。
   · 纸张、标题、日期、文字块、贴纸都按纸面坐标（794×1123）画，再乘以清晰度倍数
   · 文字的换行位置直接从页面上读出来，保证和屏幕上看到的一模一样
   · 导出总是浅色纸面，深色模式下导出也适合打印 */

const PAPER = { bg: '#fbf8f3', line: 'rgba(111, 165, 123, .18)', ink: '#2f2b27', soft: '#6f685f' };

/* ---------- 33. 小工具函数 ---------- */
// 元素在纸面上的位置（屏幕坐标 ÷ 缩放比例 = 纸面坐标）
function pageRect(el) {
  const p = page.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: (r.left - p.left) / scale, y: (r.top - p.top) / scale, w: r.width / scale, h: r.height / scale };
}

// 按 CSS 的方式算基线：文字在行框里垂直居中
function baselineIn(ctx, top, boxHeight) {
  const m = ctx.measureText('Hg');
  const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
  if (asc == null || desc == null) { ctx.textBaseline = 'middle'; return top + boxHeight / 2; }
  ctx.textBaseline = 'alphabetic';
  return top + (boxHeight - (asc + desc)) / 2 + asc;
}

// 读出文字块在屏幕上实际的每一行：逐个字符取位置，纵坐标变了就是换行
function renderedLines(item) {
  const node = elNodes.get(item.id);
  const saved = node?.style.transform;
  if (node) node.style.transform = '';               // 旋转会打乱逐字位置，量之前先摆正
  try { return measureLines(item); } finally { if (node) node.style.transform = saved; }
}
function measureLines(item) {
  const span = elNodes.get(item.id)?.querySelector('span');
  const textNode = span?.firstChild;
  if (!item.text || !textNode || textNode.nodeType !== Node.TEXT_NODE) return [];
  const text = textNode.data;
  const range = document.createRange();
  const threshold = item.size * scale * 0.5;
  const lines = [];
  let cur = '';
  let lastTop = null;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    const next = i + ch.length;
    if (ch === '\n') { lines.push(cur); cur = ''; lastTop = null; i = next; continue; }
    range.setStart(textNode, i);
    range.setEnd(textNode, next);
    const r = range.getClientRects()[0];
    if (r && lastTop !== null && r.top - lastTop > threshold) {
      lines.push(cur.replace(/\s+$/, ''));   // 自动换行处的空格不画出来
      cur = /\s/.test(ch) ? '' : ch;
    } else {
      cur += ch;
    }
    if (r) lastTop = r.top;
    i = next;
  }
  lines.push(cur);
  return lines;
}

// 把贴纸的 SVG 变成可以画到 canvas 上的图片
function loadSvgImage(svg, px) {
  return new Promise((resolve, reject) => {
    const sized = svg.replace(/<svg([^>]*)>/, (m, attrs) =>
      `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, '')} width="${px}" height="${px}">`);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('贴纸图片加载失败'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized);
  });
}

/* ---------- 34. 画整页 ---------- */
async function renderPageToCanvas(R) {
  if (editingId) finishEdit();
  const j = current();

  // 等字体加载好，否则导出的可能是备用字体
  const fontLoads = [];
  for (const it of j.elements) {
    if (it.type === 'text') {
      const f = FONTS[it.font] || FONTS.hand;
      fontLoads.push(document.fonts.load(`${f.weight} ${it.size}px ${f.css}`, it.text || 'A'));
    }
  }
  await Promise.all(fontLoads.map((p) => p.catch(() => {})));
  await document.fonts.ready;

  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W * R;
  canvas.height = PAGE_H * R;
  const ctx = canvas.getContext('2d');
  ctx.scale(R, R);

  // ① 纸张背景：和页面上用的是同一个 drawBackground()，内置样式或上传的图片都一样
  const { bg, img: bgImg } = await resolveBg(j);
  drawBackground(ctx, bg, bgImg);

  // ② 按图层顺序画贴纸、印章和文字块（纸上不印手账名和日期）
  await drawElementsForExport(ctx, j, R);
  return canvas;
}

// 按图层顺序从下往上画贴纸、印章和文字块
async function drawElementsForExport(ctx, j, R) {
  for (const it of j.elements) {
    const info = it.type !== 'text' ? stickerInfo(it) : null;   // 贴纸或印章
    if (info) {
      const img = await loadSvgImage(info.svg, Math.ceil(it.size * R));
      ctx.save();
      ctx.translate(it.x + it.size / 2, it.y + it.size / 2);   // 绕中心旋转，和 CSS 一致
      ctx.rotate(((it.rot || 0) * Math.PI) / 180);
      if (it.flip) ctx.scale(-1, 1);                              // 水平翻转
      ctx.globalAlpha = it.opacity ?? 1;                          // 透明度
      ctx.drawImage(img, -it.size / 2, -it.size / 2, it.size, it.size);
      ctx.restore();
    } else if (it.type === 'text') {
      const f = FONTS[it.font] || FONTS.hand;
      const lh = it.size * 1.35;
      ctx.font = `${f.weight} ${it.size}px ${f.css}`;
      ctx.fillStyle = it.color;
      const lines = renderedLines(it);
      ctx.save();
      if (it.rot) {                                          // 绕文字块中心旋转，和页面上一致
        const h = elNodes.get(it.id)?.offsetHeight || lh * lines.length + 8;
        const cx = it.x + it.w / 2, cy = it.y + h / 2;
        ctx.translate(cx, cy);
        ctx.rotate((it.rot * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      lines.forEach((line, i) => {
        const top = it.y + 4 + lh * i;                       // 4px = 文字块的上内边距
        ctx.fillText(line, it.x + 6, baselineIn(ctx, top, lh)); // 6px = 左内边距
      });
      ctx.restore();
    }
  }
}

/* ---------- 35. 导出弹窗 ---------- */
const exportModal = $('#exportModal');
const exportState = { format: 'png', scale: 2, canvas: null, blob: null, url: null };

const toBlob = (canvas, type, quality) =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('生成图片失败'))), type, quality));

const fmtBytes = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

// 文件名：标题 + 日期，去掉系统不允许的字符
function exportFileName() {
  const j = current();
  const d = new Date(j.createdAt);
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const name = (j.title || '').replace(/[\\/:*?"<>|]+/g, '').trim() || 'journal';
  return `${name} ${date}.${exportState.format === 'png' ? 'png' : 'jpg'}`;
}

let exportToken = 0;   // 连续切换选项时，只采用最后一次的结果
async function refreshExport() {
  const token = ++exportToken;
  $('#exportLoading').hidden = false;
  $('#exportDownload').disabled = true;
  try {
    const canvas = await renderPageToCanvas(exportState.scale);
    const type = exportState.format === 'png' ? 'image/png' : 'image/jpeg';
    const blob = await toBlob(canvas, type, 0.92);
    if (token !== exportToken) return;
    if (exportState.url) URL.revokeObjectURL(exportState.url);   // 释放上一张图占用的内存
    Object.assign(exportState, { canvas, blob, url: URL.createObjectURL(blob) });
    $('#exportPreview').src = exportState.url;
    $('#exportInfo').textContent = `${canvas.width} × ${canvas.height} 像素 · ${fmtBytes(blob.size)}`;
    $('#exportDownload').disabled = false;
  } catch (err) {
    if (token === exportToken) $('#exportInfo').textContent = `生成失败：${err.message}，请再试一次。`;
  } finally {
    if (token === exportToken) $('#exportLoading').hidden = true;
  }
}

function openExport() {
  select(null);                              // 去掉选中框，预览更干净
  exportModal.classList.remove('hidden');
  exportModal.classList.add('flex');
  $('#exportDownload').focus();
  refreshExport();
}

function closeExport() {
  exportModal.classList.add('hidden');
  exportModal.classList.remove('flex');
  $('#exportBtn').focus();
}

// 格式、清晰度的分段按钮
function bindSegment(groupSel, attr, key, parse = (v) => v) {
  const group = $(groupSel);
  group.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      exportState[key] = parse(b.dataset[attr]);
      group.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      refreshExport();
    });
  });
}
bindSegment('#exportFormat', 'format', 'format');
bindSegment('#exportScale', 'scale', 'scale', Number);

/* ---------- 36. 下载 / 复制 / 打印 ---------- */
$('#exportDownload').addEventListener('click', () => {
  if (!exportState.url) return;
  const a = document.createElement('a');
  a.href = exportState.url;
  a.download = exportFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast(`已保存：${a.download}`);
});

// 复制到剪贴板，方便直接粘贴到聊天软件；剪贴板只支持 PNG
$('#exportCopy').addEventListener('click', async () => {
  try {
    if (!exportState.canvas || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
    const png = exportState.format === 'png' ? exportState.blob : await toBlob(exportState.canvas, 'image/png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('已复制图片，可以直接粘贴');
  } catch (err) {
    toast('这个浏览器不支持复制图片，请用“下载图片”');
  }
});

// 打印：把导出的图放进 #printImage，打印样式会只显示这张图
$('#exportPrint').addEventListener('click', () => {
  if (!exportState.url) return;
  const img = $('#printImage');
  const go = () => window.print();
  if (img.src === exportState.url && img.complete) { go(); return; }
  img.onload = go;
  img.src = exportState.url;
});

$('#exportBtn').addEventListener('click', openExport);
$('#exportClose').addEventListener('click', closeExport);
exportModal.addEventListener('click', (e) => { if (e.target === exportModal) closeExport(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !exportModal.classList.contains('hidden')) closeExport();
});

/* ============================================================
   第 6 步：小工具 —— 心情打卡、日期天气印章、字数统计
   ============================================================ */

/* ---------- 37. 选项数据 ----------
   心情和天气的图标都来自 Fluent Emoji 素材（stickers/fluent-stickers.js），
   所以按钮、印章、贴纸库里的图标风格一致。 */
const MOODS = {
  happy:   { label: '开心', en: 'HAPPY',   color: '#f6c453', icon: 'fluent-smiling-face-with-smiling-eyes' },
  excited: { label: '兴奋', en: 'EXCITED', color: '#e7866a', icon: 'fluent-star-struck' },
  cozy:    { label: '温暖', en: 'COZY',    color: '#e9b6a0', icon: 'fluent-smiling-face-with-hearts' },
  calm:    { label: '平静', en: 'CALM',    color: '#a9cdb1', icon: 'fluent-relieved-face' },
  tired:   { label: '累了', en: 'TIRED',   color: '#c9c2b8', icon: 'fluent-sleeping-face' },
  sad:     { label: '低落', en: 'BLUE',    color: '#9fb7d6', icon: 'fluent-pensive-face' },
};

const WEATHER = {
  sunny:  { label: '晴',   en: 'SUNNY',  icon: 'fluent-sun' },
  partly: { label: '多云', en: 'FAIR',   icon: 'fluent-sun-behind-cloud' },
  cloudy: { label: '阴',   en: 'CLOUDY', icon: 'fluent-cloud' },
  rainy:  { label: '雨',   en: 'RAINY',  icon: 'fluent-cloud-with-rain' },
  storm:  { label: '雷雨', en: 'STORMY', icon: 'fluent-cloud-with-lightning-and-rain' },
  snowy:  { label: '雪',   en: 'SNOWY',  icon: 'fluent-snowflake' },
  windy:  { label: '风',   en: 'WINDY',  icon: 'fluent-wind-face' },
  foggy:  { label: '雾',   en: 'FOGGY',  icon: 'fluent-fog' },
};

// 印泥颜色：[主色, 名字, 浅色底]
// 有 AI 小图标时，按钮上显示它（印章的“彩色”图标仍用 Fluent）
for (const k of Object.keys(WEATHER)) WEATHER[k].aiIcon = aiIcon('weather', k);
for (const k of Object.keys(MOODS)) MOODS[k].aiIcon = aiIcon('mood', k);

const STAMP_COLORS = {
  red:    ['#c4553f', '番茄红', '#fbe7e0'],
  green:  ['#45734f', '薄荷绿', '#e2efe5'],
  blue:   ['#3d6b8c', '钢笔蓝', '#e1ecf5'],
  orange: ['#b07a2a', '焦糖',   '#f8ecd4'],
  purple: ['#8a6aa0', '葡萄紫', '#efe6f4'],
};

// 小图标：<img> 显示某张 Fluent 贴纸
function iconImg(kind, size = 20) {
  const img = new Image(size, size);
  img.alt = '';
  img.draggable = false;
  if (STICKERS[kind]) img.src = svgDataUrl(STICKERS[kind].svg);
  return img;
}

// 把一张贴纸的 SVG 嵌进另一张 SVG 的指定位置（印章里放天气、心情图标用）
function nestedSvg(kind, x, y, size) {
  const svg = STICKERS[kind]?.svg;
  if (!svg) return '';
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 32 32';
  const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${viewBox}">${inner}</svg>`;
}

// 全局设置（字数目标、印泥颜色）也存在同一条 localStorage 里
function settings() {
  data.settings ||= {};
  data.settings.wordGoal ||= 50;
  if (!STAMP_COLORS[data.settings.stampColor]) data.settings.stampColor = 'red';
  return data.settings;
}

/* ---------- 38. 心情打卡 ----------
   心情记在这一页手账上（journal.mood），侧边栏列表会显示色点，
   下面一排小圆点是最近 7 页的心情，可以一眼看出这周的状态。 */
function renderMoodTool() {
  const j = current();
  const picker = $('#moodPicker');
  picker.innerHTML = '';
  for (const [key, m] of Object.entries(MOODS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mood-btn';
    b.setAttribute('aria-pressed', String(j.mood === key));
    b.append(iconImg(m.aiIcon || m.icon, 18), m.label);
    b.addEventListener('click', () => {
      j.mood = j.mood === key ? null : key;   // 再点一次取消
      commit(j);
      renderMoodTool();
      renderJournalList();
      toast(j.mood ? `已记录心情：${m.label}` : '已取消心情打卡');
    });
    picker.appendChild(b);
  }
  $('#moodSummary').textContent = j.mood ? MOODS[j.mood].label : '未打卡';

  const history = $('#moodHistory');
  history.innerHTML = '';
  for (const x of sortedJournals().slice(0, 7).reverse()) {   // 从旧到新排
    const dot = document.createElement('span');
    const m = MOODS[x.mood];
    dot.className = 'mood-dot' + (m ? '' : ' is-empty');
    if (m) dot.style.background = m.color;
    dot.title = `${fmtShort(x.createdAt)} ${x.title}：${m ? m.label : '未打卡'}`;
    history.appendChild(dot);
  }
}

/* ---------- 39. 日期天气印章 ----------
   印章是一个特殊的画布元素（type: 'stamp'），只保存数据：
     天气、心情、日期、颜色 + 样式 style、底色 fill、图标 icons（color 彩色 / line 线稿）、做旧 aged
   SVG 每次按数据生成，所以盖好后还能随时改样式，也能像贴纸一样拖动、缩放、旋转、撤销、导出。
   图标来源：彩色 = Fluent Emoji（MIT）；线稿 = OpenMoji 黑色线条（CC BY-SA 4.0），换成印泥颜色。 */
const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const SERIF = "Georgia, 'Times New Roman', serif";
const HAND = "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive";

const STAMP_STYLES = {
  postage:  '邮票',
  postmark: '圆形邮戳',
  rubber:   '方形印章',
  tag:      '吊牌',
  calendar: '日历页',
  polaroid: '拍立得',
};
const STAMP_DEFAULTS = { style: 'postage', fill: true, icons: window.AI_ASSETS ? 'ai' : 'color', aged: false };
const STAMP_ICON_MODES = window.INS_ASSETS ? { ai: '奶油风' }
  : window.AI_ASSETS ? { ai: 'AI 手绘', color: '彩色', line: '线稿' } : { color: '彩色', line: '线稿' };
const DEFAULT_ICON_MODE = Object.keys(STAMP_ICON_MODES)[0];
const AI_FRAMES = { ...(window.AI_ASSETS?.frames || {}), ...(INS?.frames || {}) };   // 有奶油风边框就用奶油风
if (AI_FRAMES.square) STAMP_STYLES.aiPostage = '手绘邮票';
if (AI_FRAMES.round) STAMP_STYLES.aiRound = '手绘邮戳';

// 盖章面板上的当前选项（记在全局设置里，下次打开还在）
function stampOptions() {
  const st = settings();
  st.stamp = { ...STAMP_DEFAULTS, ...(st.stamp || {}) };
  if (!STAMP_STYLES[st.stamp.style]) st.stamp.style = 'postage';
  return st.stamp;
}

// 印章里的图标：线稿模式用 OpenMoji 黑色线条换成印泥色，否则用 Fluent 彩色图标
function stampIcon(key, kind, x, y, size, icons, ink) {
  const line = window.OPENMOJI_LINE?.[key];
  if (icons === 'ai') {                           // AI 手绘的小图标
    const k = aiIcon('weather', key) || aiIcon('mood', key);
    if (k) return nestedSvg(k, x, y, size);
  }
  if (icons === 'line' && line) {
    const svg = line.replace(/#000000|#000\b/gi, ink).replace(/stroke-width="2"/g, 'stroke-width="3"');
    const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 72 72';
    const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${viewBox}">${inner}</svg>`;
  }
  return nestedSvg(kind, x, y, size);
}

// 文字小工具：印章是独立的 SVG 图片，只能用系统字体
const svgText = (x, y, size, text, { c, weight = 700, ls = 0, font = SERIF, opacity = 1, italic = false } = {}) =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-family="${font}" font-size="${size}" font-weight="${weight}"`
  + `${italic ? ' font-style="italic"' : ''} letter-spacing="${ls}" fill="${c}" opacity="${opacity}">${text}</text>`;

// 做旧：用噪点把印迹抠出斑驳的小洞，像真的印泥盖出来的
const AGED_FILTER = `<filter id="aged" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n"/>
  <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.6 2.2" result="m"/>
  <feComposite in="SourceGraphic" in2="m" operator="in"/></filter>`;
const SHADOW_FILTER = `<filter id="sh" x="-10%" y="-10%" width="120%" height="120%">
  <feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#3b302a" flood-opacity=".18"/></filter>`;

/* 6 种样式，每种都按 fill（加不加底色）画两个版本。v 里是颜色、文字、图标等现成的值 */
const STAMP_DRAW = {
  // 邮票：齿孔边 + 虚线内框，天气图标在上，日期在下，右上角心情小圆章
  postage(o, v) {
    let holes = '';
    for (let i = 0; i <= 11; i++) {
      const p = 5 + i * 10;
      holes += `<circle cx="${p}" cy="0" r="3.4"/><circle cx="${p}" cy="120" r="3.4"/><circle cx="0" cy="${p}" r="3.4"/><circle cx="120" cy="${p}" r="3.4"/>`;
    }
    const paper = o.fill
      ? `<g filter="url(#sh)"><rect x="1" y="1" width="118" height="118" fill="#fffdf8" mask="url(#perf)"/></g>
         <rect x="11" y="11" width="98" height="98" rx="3" fill="${v.tint}"/>`
      : `<rect x="3" y="3" width="114" height="114" fill="none" stroke="${v.c}" stroke-width="2.4" stroke-dasharray="0.1 6" stroke-linecap="round"/>`;
    return {
      defs: `<mask id="perf"><rect width="120" height="120" fill="#fff"/><g fill="#000">${holes}</g></mask>`,
      svg: `${paper}
        <rect x="15" y="15" width="90" height="90" rx="2" fill="none" stroke="${v.c}" stroke-width="1" stroke-dasharray="3 2.5" opacity=".55"/>
        ${v.icon(35, 19, 50)}
        ${svgText(60, 87, 15, `${v.t.MON} ${v.t.DD}`, { c: v.c, ls: 1 })}
        ${svgText(60, 99, 7, `${v.t.WD} · ${v.w.en}`, { c: v.c, weight: 400, ls: 1.6, opacity: 0.85 })}
        ${v.m ? `<circle cx="99" cy="21" r="13.5" fill="${o.fill ? '#fffdf8' : 'none'}" stroke="${v.c}" stroke-width="1.2"/>${v.mood(88.5, 10.5, 21)}` : ''}`,
    };
  },

  // 圆形邮戳：外圈弧形文字 LITTLE DAYS + 心情/天气，中间图标和日期
  postmark(o, v) {
    const bottom = v.m ? `FEELING ${v.m.en}` : `${v.w.en} DAY`;
    return {
      defs: `<path id="pmT" d="M 17 60 A 43 43 0 0 1 103 60"/><path id="pmB" d="M 11 60 A 49 49 0 0 0 109 60"/>`,
      svg: `<circle cx="60" cy="60" r="56" fill="${o.fill ? v.tint : 'none'}" stroke="${v.c}" stroke-width="2.6"/>
        <circle cx="60" cy="60" r="39" fill="${o.fill ? '#fffdf8' : 'none'}" stroke="${v.c}" stroke-width="1.2"/>
        <text font-family="${SERIF}" font-size="9" font-weight="700" letter-spacing="2.4" fill="${v.c}"><textPath href="#pmT" startOffset="50%" text-anchor="middle">LITTLE DAYS</textPath></text>
        <text font-family="${SERIF}" font-size="8" font-weight="700" letter-spacing="1.6" fill="${v.c}"><textPath href="#pmB" startOffset="50%" text-anchor="middle">${bottom}</textPath></text>
        <circle cx="12" cy="60" r="2" fill="${v.c}"/><circle cx="108" cy="60" r="2" fill="${v.c}"/>
        ${v.icon(44, 27, 32)}
        ${svgText(60, 74, 11.5, `${v.t.MON} ${v.t.DD}`, { c: v.c, ls: 1 })}
        ${svgText(60, 85, 7.5, v.t.YYYY, { c: v.c, weight: 400, ls: 1.5 })}`,
    };
  },

  // 方形橡皮章：粗细双线框，左边图标，右边大号日期
  rubber(o, v) {
    return {
      svg: `<rect x="7" y="17" width="106" height="86" rx="7" fill="${o.fill ? v.tint : 'none'}" stroke="${v.c}" stroke-width="3.2"/>
        <rect x="12.5" y="22.5" width="95" height="75" rx="3.5" fill="none" stroke="${v.c}" stroke-width="1.1"/>
        <line x1="64" y1="30" x2="64" y2="90" stroke="${v.c}" stroke-width="1" stroke-dasharray="2 2.5" opacity=".7"/>
        ${v.icon(17, 28, 38)}
        ${v.m ? v.mood(44, 56, 16) : ''}
        ${svgText(37, 87, 7, v.w.en, { c: v.c, ls: 1.4 })}
        ${svgText(86, 41, 10, v.t.MON, { c: v.c, ls: 2 })}
        ${svgText(86, 73, 30, v.t.DD, { c: v.c })}
        ${svgText(86, 87, 7, `${v.t.WD} ${v.t.YYYY}`, { c: v.c, weight: 400, ls: 0.6 })}`,
    };
  },

  // 吊牌：切角标签 + 挂绳
  tag(o, v) {
    return {
      svg: `<path d="M60 21 C 60 10, 70 5, 82 2" fill="none" stroke="${v.c}" stroke-width="1.4" stroke-linecap="round"/>
        <path d="M30 12 H90 L106 28 V106 Q106 112 100 112 H20 Q14 112 14 106 V28 Z" fill="${o.fill ? v.tint : 'none'}" stroke="${v.c}" stroke-width="2"/>
        <circle cx="60" cy="26" r="4.6" fill="${o.fill ? '#fffdf8' : 'none'}" stroke="${v.c}" stroke-width="1.5"/>
        ${v.icon(37, 36, 46)}
        ${v.m ? v.mood(80, 36, 18) : ''}
        ${svgText(60, 96, 13, `${v.t.MON} ${v.t.DD}`, { c: v.c, ls: 1 })}
        ${svgText(60, 106, 6.5, `${v.t.WD} · ${v.w.en}`, { c: v.c, weight: 400, ls: 1.2 })}`,
    };
  },

  // 日历页：顶部月份色条 + 线圈，大号日期，右边天气
  calendar(o, v) {
    const rings = [32, 60, 88].map((x) =>
      `<rect x="${x - 3}" y="7" width="6" height="14" rx="3" fill="${o.fill ? '#e9e4da' : 'none'}" stroke="${v.c}" stroke-width="1.3"/>`).join('');
    return {
      svg: `<rect x="12" y="14" width="96" height="98" rx="7" fill="${o.fill ? '#fffdf8' : 'none'}" stroke="${v.c}" stroke-width="2"${o.fill ? ' filter="url(#sh)"' : ''}/>
        <path d="M12 21 Q12 14 19 14 H101 Q108 14 108 21 V40 H12 Z" fill="${o.fill ? v.c : 'none'}" stroke="${v.c}" stroke-width="2"/>
        ${svgText(60, 32, 10, `${v.t.MON} ${v.t.YYYY}`, { c: o.fill ? '#fffdf8' : v.c, ls: 2.5 })}
        ${rings}
        ${svgText(40, 84, 34, v.t.DD, { c: v.c })}
        ${svgText(40, 100, 8, v.t.WD, { c: v.c, weight: 400, ls: 2 })}
        ${v.icon(62, 48, 36)}
        ${v.m ? v.mood(90, 42, 16) : ''}
        ${svgText(81, 100, 6.5, v.w.en, { c: v.c, ls: 1 })}`,
    };
  },

  // 拍立得：白边相纸 + 顶部纸胶带，照片区是天气，下方手写日期
  polaroid(o, v) {
    return {
      svg: `<rect x="16" y="6" width="88" height="108" rx="2.5" fill="${o.fill ? '#fffefb' : 'none'}"
          stroke="${o.fill ? 'rgba(59, 48, 42, .15)' : v.c}" stroke-width="${o.fill ? 1 : 2}"${o.fill ? ' filter="url(#sh)"' : ''}/>
        <rect x="23" y="13" width="74" height="72" fill="${o.fill ? v.tint : 'none'}"
          stroke="${o.fill ? 'none' : v.c}" stroke-width="1.2"${o.fill ? '' : ' stroke-dasharray="3 2.5"'}/>
        ${o.fill ? '<rect x="44" y="0" width="32" height="11" fill="rgba(191, 225, 229, .85)" transform="rotate(-6 60 6)"/>' : ''}
        ${v.icon(36, 25, 48)}
        ${v.m ? v.mood(76, 63, 18) : ''}
        ${svgText(60, 101, 12.5, `${v.t.MON} ${v.t.DD}`, { c: v.c, weight: 400, font: HAND, italic: true })}
        ${svgText(60, 110, 5.5, `${v.t.WD} · ${v.w.en}`, { c: v.c, weight: 400, ls: 1.2, opacity: 0.8 })}`,
    };
  },

  // 手绘邮票：AI 画的齿孔邮票框，框里放天气图标和日期（文字用印泥颜色）
  aiPostage(o, v) {
    return {
      svg: `${aiFrame('square')}
        ${v.icon(36, 25, 48)}
        ${svgText(60, 87, 13.5, `${v.t.MON} ${v.t.DD}`, { c: v.c, ls: 1 })}
        ${svgText(60, 97, 6.2, `${v.t.WD} · ${v.w.en}`, { c: v.c, weight: 400, ls: 1.4, opacity: 0.85 })}
        ${v.m ? v.mood(79, 23, 19) : ''}`,
    };
  },

  // 手绘邮戳：AI 画的圆形花边框
  aiRound(o, v) {
    return {
      svg: `${aiFrame('round')}
        ${v.icon(40, 28, 40)}
        ${svgText(60, 82, 12, `${v.t.MON} ${v.t.DD}`, { c: v.c, ls: 1 })}
        ${svgText(60, 92, 6, `${v.t.WD} · ${v.t.YYYY}`, { c: v.c, weight: 400, ls: 1.2, opacity: 0.85 })}
        ${v.m ? v.mood(72, 30, 16) : ''}`,
    };
  },
};
// AI 画框：作为整张印章的底图
function aiFrame(name) {
  const src = AI_FRAMES[name];
  return src ? `<image href="${src}" xlink:href="${src}" x="0" y="0" width="120" height="120"/>` : '';
}

function stampSvg(item) {
  const o = {
    style: STAMP_STYLES[item.style] ? item.style : 'postage',
    fill: item.fill !== false,
    icons: STAMP_ICON_MODES[item.icons] ? item.icons : DEFAULT_ICON_MODE,
    aged: !!item.aged,
  };
  const [c, , tint] = STAMP_COLORS[item.color] || STAMP_COLORS.red;
  const wKey = WEATHER[item.weather] ? item.weather : 'sunny';
  const w = WEATHER[wKey];
  const m = MOODS[item.mood];
  const d = new Date(item.date);
  const v = {
    c, tint, w, m,
    t: { MON: MONTH_SHORT[d.getMonth()], DD: pad(d.getDate()), YYYY: d.getFullYear(), WD: WEEKDAY_SHORT[d.getDay()] },
    icon: (x, y, s) => stampIcon(wKey, w.icon, x, y, s, o.icons, c),
    mood: (x, y, s) => (m ? stampIcon(item.mood, m.icon, x, y, s, o.icons, c) : ''),
  };
  const body = STAMP_DRAW[o.style](o, v);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 120 120">
    <defs>${SHADOW_FILTER}${o.aged ? AGED_FILTER : ''}${body.defs || ''}</defs>
    <g${o.aged ? ' filter="url(#aged)"' : ''}>${body.svg}</g>
  </svg>`;
}

/* ---------- 39-1. 印章选项面板 ----------
   左侧“盖章”工具和右侧属性面板（选中已盖的印章时）共用这一套控件：
   样式（带实时缩略图）、底色、线稿、做旧、颜色。 */
function buildStampControls(box, getState, onChange) {
  const render = () => {
    const st = getState();
    box.innerHTML = '';
    const label = (text) => Object.assign(document.createElement('span'), { className: 'p-lab', textContent: text });

    // 样式：每种都用当前的天气、颜色画一个缩略图
    const grid = document.createElement('div');
    grid.className = 'stamp-styles';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', '印章样式');
    for (const [key, name] of Object.entries(STAMP_STYLES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'stamp-style';
      b.setAttribute('aria-pressed', String((st.style || 'postage') === key));
      const img = new Image();
      img.alt = '';
      img.src = svgDataUrl(stampSvg({ ...st, id: 'pv', style: key }));
      b.append(img, Object.assign(document.createElement('span'), { textContent: name }));
      b.addEventListener('click', () => { onChange({ style: key }); render(); });
      grid.appendChild(b);
    }
    box.appendChild(grid);

    // 开关：底色 / 线稿图标 / 做旧
    const row = document.createElement('div');
    row.className = 'chips';
    const chip = (text, on, title, patch) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'opt-chip';
      b.textContent = text;
      b.title = title;
      b.setAttribute('aria-pressed', String(on));
      b.addEventListener('click', () => { onChange(patch); render(); });
      row.appendChild(b);
    };
    chip('底色', st.fill !== false, '加不加底色：关掉就是透明的纯印迹', { fill: st.fill === false });
    const modes = Object.entries(STAMP_ICON_MODES);
    for (const [mode, name] of modes.length > 1 ? modes : []) {   // 图标风格多选一（只有一种时不显示）
      chip(`${name}图标`, (STAMP_ICON_MODES[st.icons] ? st.icons : DEFAULT_ICON_MODE) === mode,
        { ai: 'AI 画的手绘小图标', color: '彩色扁平图标', line: '和印泥同色的线条（像真的橡皮章）' }[mode], { icons: mode });
    }
    chip('做旧', !!st.aged, '加一点斑驳的印泥质感', { aged: !st.aged });
    box.appendChild(row);

    // 颜色：和上面的开关排在同一行
    const colors = document.createElement('div');
    colors.className = 'inks';
    colors.append(label('颜色'));
    for (const [key, [hex, name]] of Object.entries(STAMP_COLORS)) {
      const s = document.createElement('button');
      s.type = 'button';
      s.className = 'ink-swatch';
      s.style.background = hex;
      s.title = name;
      s.setAttribute('aria-label', `印章颜色：${name}`);
      s.setAttribute('aria-pressed', String(st.color === key));
      s.addEventListener('click', () => { onChange({ color: key }); render(); });
      colors.appendChild(s);
    }
    row.appendChild(colors);
  };
  render();
  return render;
}

/* ---------- 39-2. 左侧“日期天气印章”工具 ---------- */
function stampDraft() {
  const j = current();
  return { ...stampOptions(), color: settings().stampColor, weather: j.weather, mood: j.mood, date: j.createdAt, id: 'preview' };
}

function updateStampPreview() {
  const preview = $('#stampPreview');
  preview.innerHTML = '';
  const img = new Image();
  img.alt = '印章预览';
  img.src = svgDataUrl(stampSvg(stampDraft()));
  preview.appendChild(img);
}

function renderStampTool() {
  const j = current();
  if (!WEATHER[j.weather]) j.weather = 'sunny';
  const picker = $('#weatherPicker');
  picker.innerHTML = '';
  for (const [key, w] of Object.entries(WEATHER)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'weather-btn';
    b.title = w.label;
    b.setAttribute('aria-pressed', String(j.weather === key));
    b.append(iconImg(w.aiIcon || w.icon, 24), w.label);
    b.addEventListener('click', () => {
      j.weather = key;
      commit(j);
      renderStampTool();
    });
    picker.appendChild(b);
  }

  buildStampControls($('#stampOptions'), stampDraft, (patch) => {
    if (patch.color) settings().stampColor = patch.color;
    else Object.assign(stampOptions(), patch);
    Store.save(data);
    updateStampPreview();
  });
  updateStampPreview();
}

function addStamp() {
  if (editingId) finishEdit();
  const j = current();
  const size = 150;
  const opts = stampOptions();
  const item = {
    id: uid(),
    type: 'stamp',
    weather: j.weather || 'sunny',
    mood: j.mood,                         // 盖章时的心情，之后改打卡不会影响已盖好的章
    date: j.createdAt,
    color: settings().stampColor,
    style: opts.style, fill: opts.fill, icons: opts.icons, aged: opts.aged,
    size,
    x: Math.max(16, PAGE_W - size - 56),  // 默认盖在右上角，标题下方
    y: 132,
    rot: -6 - Math.round(Math.random() * 8),
  };
  j.elements.push(item);
  commit(j);
  selectedId = item.id;
  renderElements();
  renderInspector();
  setSidebar(false);
  toast('盖好了：可以拖动、缩放、旋转，在属性里还能换样式');
}
$('#stampBtn').addEventListener('click', addStamp);

/* ---------- 40. 字数统计 ----------
   统计这一页所有文字块里的英文单词（don't、I'm 算一个词）。
   目标字数是全局设置，所有手账共用。 */
const WORD_RE_COUNT = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

function updateWordCount() {
  const j = current();
  const words = j.elements
    .filter((e) => e.type === 'text')
    .reduce((n, e) => n + (e.text.match(WORD_RE_COUNT)?.length || 0), 0);
  const goal = settings().wordGoal;
  const pct = Math.min(100, Math.round((words / goal) * 100));
  $('#wordCount').textContent = words;
  $('#wordBar').style.width = `${pct}%`;
  $('#wordProgress').setAttribute('aria-valuenow', String(pct));
  $('#wordMsg').textContent = words >= goal
    ? `今天的目标完成了，写了 ${words} 个词。`
    : words === 0 ? `今天的目标是 ${goal} 个词，开始写吧。` : `还差 ${goal - words} 个词达到目标。`;
}

const goalInput = $('#wordGoal');
goalInput.addEventListener('change', () => {
  const v = Math.round(clamp(Number(goalInput.value) || 50, 1, 2000));
  goalInput.value = v;
  settings().wordGoal = v;
  Store.save(data);
  updateWordCount();
});

/* ---------- 41. 刷新所有小工具 ---------- */
function renderTools() {
  renderMoodTool();
  renderStampTool();
  goalInput.value = settings().wordGoal;
  updateWordCount();
}

/* ============================================================
   纸张背景 —— 12 种内置样式 + 上传自己的图片
   ============================================================
   每本手账各有自己的背景（journal.background）：
     { type: 'preset', preset: 'lined' }            内置样式
     { type: 'image', id: '图片 id', fade: 15 }      上传的图片，fade = 淡化程度（%）
   页面上和导出时都用同一个 drawBackground() 画，所以看到的就是导出的。 */

/* ---------- 42. 内置背景样式 ---------- */
// 固定种子的随机数：牛皮纸的纹理每次画出来都一样（页面和导出一致）
function seeded(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const bgLines = (color, top = 195, step = 36) => (ctx) => {
  ctx.fillStyle = color;
  for (let y = top; y < PAGE_H; y += step) ctx.fillRect(0, y, PAGE_W, 1);
};
const bgDots = (color) => (ctx) => {
  ctx.fillStyle = color;
  for (let x = 14; x < PAGE_W; x += 26) for (let y = 14; y < PAGE_H; y += 26) {
    ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
  }
};
const bgGrid = (color, step = 26) => (ctx) => {
  ctx.fillStyle = color;
  for (let x = 0; x < PAGE_W; x += step) ctx.fillRect(x, 0, 1, PAGE_H);
  for (let y = 0; y < PAGE_H; y += step) ctx.fillRect(0, y, PAGE_W, 1);
};
const bgGradient = (stops) => (ctx) => {
  const g = ctx.createLinearGradient(0, 0, 0, PAGE_H);
  stops.forEach(([pos, color]) => g.addColorStop(pos, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
};

let sheetLoading = null;
const SHEET_TILE = 800;   // 棉浆纸纹理一块多大（纸面像素），和原图一样大，导出时才清楚
const BG_PRESETS = {
  // 新手账默认的纸：只有淡淡的纸纹。折痕、装订阴影是界面画的，不在这里，所以不会进导出的图片
  sheet:   { label: '棉浆纸',   bg: '#e6e2d4', load: () => (sheetLoading ||= loadImage(window.SHEET_PAPER).catch(() => null)), draw: (ctx) => {
    const img = aiBgImgs.get('sheet:ready');
    if (!img) return;                                // 还没加载好时先只画底色
    for (let y = 0; y < PAGE_H; y += SHEET_TILE) for (let x = 0; x < PAGE_W; x += SHEET_TILE) ctx.drawImage(img, x, y, SHEET_TILE, SHEET_TILE);
  } },
  lined:   { label: '横线本',   bg: '#fbf8f3', draw: bgLines('rgba(111, 165, 123, .22)') },
  dots:    { label: '点阵',     bg: '#fbf8f3', draw: bgDots('rgba(111, 100, 90, .30)') },
  grid:    { label: '方格',     bg: '#fbfaf6', draw: bgGrid('rgba(111, 165, 123, .20)') },
  plain:   { label: '素纸',     bg: '#fbf8f3' },
  letter:  { label: '信纸',     bg: '#fffdf8', draw: (ctx) => {
    ctx.fillStyle = '#cfdcea';
    for (let y = 200; y < PAGE_H - 60; y += 36) ctx.fillRect(56, y, PAGE_W - 112, 1);
    ctx.fillStyle = 'rgba(228, 140, 130, .7)';
    ctx.fillRect(92, 0, 1.5, PAGE_H);
  } },
  kraft:   { label: '牛皮纸',   bg: '#d9b98f', draw: (ctx) => {
    const r = seeded(7);
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = r() > 0.5 ? 'rgba(110, 72, 36, .20)' : 'rgba(255, 240, 215, .30)';
      const s = 0.6 + r() * 1.8;
      ctx.fillRect(r() * PAGE_W, r() * PAGE_H, s, s);
    }
  } },
  gingham: { label: '格子布',   bg: '#fffaf6', draw: (ctx) => {
    ctx.fillStyle = 'rgba(214, 92, 84, .18)';
    for (let x = 0; x < PAGE_W; x += 56) ctx.fillRect(x, 0, 28, PAGE_H);
    for (let y = 0; y < PAGE_H; y += 56) ctx.fillRect(0, y, PAGE_W, 28);
  } },
  stripes: { label: '糖果条纹', bg: '#fff7f2', draw: (ctx) => {
    ctx.fillStyle = '#fbe1d6';
    for (let x = 0; x < PAGE_W; x += 60) ctx.fillRect(x, 0, 30, PAGE_H);
  } },
  mint:    { label: '薄荷点点', bg: '#e9f3ec', draw: bgDots('rgba(69, 115, 79, .25)') },
  sticky:  { label: '便签黄',   bg: '#fdf1b8', draw: bgLines('rgba(176, 122, 42, .25)') },
  sky:     { label: '晴空',     bg: '#e6f0fa', draw: bgGradient([[0, '#d9e9f8'], [1, '#fdf6ee']]) },
  sunset:  { label: '晚霞',     bg: '#fbd7c6', draw: bgGradient([[0, '#fbd3c4'], [0.55, '#f1dcec'], [1, '#d3dff3']]) },
  graph:   { label: '工程网格', bg: '#f4f8fc', draw: (ctx) => {
    ctx.fillStyle = 'rgba(80, 130, 190, .12)';
    for (let x = 0; x < PAGE_W; x += 13) ctx.fillRect(x, 0, 1, PAGE_H);
    for (let y = 0; y < PAGE_H; y += 13) ctx.fillRect(0, y, PAGE_W, 1);
    ctx.fillStyle = 'rgba(80, 130, 190, .22)';
    for (let x = 0; x < PAGE_W; x += 65) ctx.fillRect(x, 0, 1, PAGE_H);
    for (let y = 0; y < PAGE_H; y += 65) ctx.fillRect(0, y, PAGE_W, 1);
  } },
  notebook:{ label: '活页本',   bg: '#ffffff', draw: (ctx) => {
    bgLines('rgba(120, 160, 205, .30)', 120, 32)(ctx);
    ctx.fillStyle = 'rgba(228, 140, 130, .65)';
    ctx.fillRect(70, 0, 1.5, PAGE_H);
    for (let y = 48; y < PAGE_H; y += 72) {         // 左边的打孔
      ctx.beginPath(); ctx.arc(30, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ece7de'; ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, .08)'; ctx.lineWidth = 1; ctx.stroke();
    }
  } },
  polka:   { label: '波点',     bg: '#fff4f3', draw: (ctx) => {
    ctx.fillStyle = 'rgba(240, 150, 150, .35)';
    for (let y = 30, row = 0; y < PAGE_H + 30; y += 48, row++) {
      for (let x = row % 2 ? 54 : 30; x < PAGE_W + 30; x += 48) {
        ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
      }
    }
  } },
  checker: { label: '棋盘格',   bg: '#ffffff', draw: (ctx) => {
    ctx.fillStyle = '#eef6f0';
    for (let y = 0, r = 0; y < PAGE_H; y += 44, r++) {
      for (let x = r % 2 ? 44 : 0; x < PAGE_W; x += 88) ctx.fillRect(x, y, 44, 44);
    }
  } },
  diagonal:{ label: '斜纹',     bg: '#f5f1fb', draw: (ctx) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(150, 120, 200, .16)';
    ctx.lineWidth = 14;
    for (let x = -PAGE_H; x < PAGE_W + PAGE_H; x += 46) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + PAGE_H, PAGE_H); ctx.stroke();
    }
    ctx.restore();
  } },
  washi:   { label: '和纸',     bg: '#f6f1e7', draw: (ctx) => {
    const r = seeded(11);
    ctx.lineWidth = 1;
    for (let i = 0; i < 700; i++) {                  // 细细的纤维
      ctx.strokeStyle = `rgba(150, 120, 80, ${0.05 + r() * 0.08})`;
      const x = r() * PAGE_W, y = r() * PAGE_H, a = r() * Math.PI, len = 8 + r() * 26;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * len / 2 + (r() - 0.5) * 6, y + Math.sin(a) * len / 2, x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
  } },
  wave:    { label: '波浪线',   bg: '#f2f8f8', draw: (ctx) => {
    ctx.strokeStyle = 'rgba(70, 150, 160, .22)';
    ctx.lineWidth = 1.5;
    for (let y = 60; y < PAGE_H; y += 40) {
      ctx.beginPath();
      for (let x = 0; x <= PAGE_W; x += 6) ctx.lineTo(x, y + Math.sin(x / 26) * 5);
      ctx.stroke();
    }
  } },
  lavender:{ label: '薰衣草',   bg: '#ece6f6', draw: bgGradient([[0, '#efe8fa'], [1, '#f9eef4']]) },
};
/* 开源图案背景：Hero Patterns（Steve Schoger，CC BY 4.0），见 stickers/hero-patterns.js
   每个图案是一块可以无缝平铺的 SVG，换上图案色后用 canvas 的 createPattern 铺满整页。 */
const patternImgs = new Map();   // 图案名 → { img, ready }
function loadPattern(name) {
  if (!patternImgs.has(name)) {
    const p = window.HERO_PATTERNS[name];
    const img = new Image();
    const ready = new Promise((resolve) => {
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
    });
    img.src = svgDataUrl(p.svg.replaceAll('#C0FFEE', p.color));
    patternImgs.set(name, { img, ready });
  }
  return patternImgs.get(name).ready;
}
for (const [name, p] of Object.entries(window.HERO_PATTERNS || {})) {
  BG_PRESETS[`hero-${name}`] = {
    label: p.label, bg: p.paper, group: 'pattern', pattern: name,
    draw: (ctx) => {
      const rec = patternImgs.get(name);
      if (!rec || !rec.img.complete || !rec.img.naturalWidth) return;   // 还没加载好时先只画底色
      ctx.save();
      ctx.globalAlpha = p.opacity;
      ctx.fillStyle = ctx.createPattern(rec.img, 'repeat');
      ctx.fillRect(0, 0, PAGE_W, PAGE_H);
      ctx.restore();
    },
  };
}

/* AI 插画背景（ai-assets/ai-backgrounds.js）：竖版整页插画，按“铺满”的方式画 */
const aiBgImgs = new Map();   // 背景 key → 加载好的 <img>
for (const b of [...(INS?.backgrounds || []), ...(window.INS_MIX?.backgrounds || [])].map((x) => ({ ...x, group: 'ins' })).concat(window.AI_BACKGROUNDS || [])) {
  BG_PRESETS[b.key] = {
    label: b.label, bg: '#fbf8f3', group: b.group || 'ai',
    load: () => {
      if (!aiBgImgs.has(b.key)) aiBgImgs.set(b.key, loadImage(b.src).catch(() => null));
      return aiBgImgs.get(b.key);
    },
    draw: (ctx) => {
      const img = aiBgImgs.get(b.key + ':ready');
      if (!img) return;                              // 还没加载好时先只画底色
      const s = Math.max(PAGE_W / img.naturalWidth, PAGE_H / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      ctx.drawImage(img, (PAGE_W - w) / 2, (PAGE_H - h) / 2, w, h);
    },
  };
}
// 加载完成后把图片记下来，draw() 是同步的，直接取用
async function loadBgPreset(p) {
  if (p?.pattern) await loadPattern(p.pattern);
  if (p?.load) {
    const key = Object.keys(BG_PRESETS).find((k) => BG_PRESETS[k] === p);
    const img = await p.load();
    if (img) aiBgImgs.set(key + ':ready', img);
  }
}

// 背景分组，面板上用标签切换
const BG_GROUPS = {
  paper: '本子',
  ...(INS?.backgrounds?.length ? { ins: 'ins 风' } : {}),
  ...(window.AI_BACKGROUNDS?.length ? { ai: 'AI 插画' } : {}),
  soft: '柔色', pattern: '图案',
};
const PAPER_KEYS = ['sheet', 'lined', 'dots', 'grid', 'plain', 'letter', 'notebook', 'graph', 'sticky'];
for (const [k, p] of Object.entries(BG_PRESETS)) p.group ||= PAPER_KEYS.includes(k) ? 'paper' : 'soft';
let bgGroup = null;   // null = 跟着当前背景所在的组

// 没有写 background 的都是以前的手账：保持横线本。新手账的默认纸在 createJournal() 里写明
const DEFAULT_BG = { type: 'preset', preset: 'lined' };
const currentBg = (j = current()) => j.background || DEFAULT_BG;

/* ---------- 43. 上传的图片存在 IndexedDB ----------
   localStorage 只有约 5MB，放不下几张照片；IndexedDB 容量大得多，同样存在本机浏览器里。
   每张图存成 { id, name, data（压缩后的 JPEG）, thumb（缩略图）, createdAt }。 */
const ImageDB = {
  dbPromise: null,
  open() {
    this.dbPromise ||= new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      // 版本 2：在“背景图片”之外，新增“自己上传的贴纸”。升级时旧的背景图片原样保留
      const req = indexedDB.open('littledays', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('backgrounds')) db.createObjectStore('backgrounds', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('stickers')) db.createObjectStore('stickers', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  },
  async run(mode, fn, store = 'backgrounds') {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  },
  put: (rec) => ImageDB.run('readwrite', (s) => s.put(rec)),
  get: (id) => ImageDB.run('readonly', (s) => s.get(id)),
  all: () => ImageDB.run('readonly', (s) => s.getAll()),
  remove: (id) => ImageDB.run('readwrite', (s) => s.delete(id)),
  // 自己上传的贴纸：{ id, name, data（图片 data URL）, w, h, createdAt }
  putSticker: (rec) => ImageDB.run('readwrite', (s) => s.put(rec), 'stickers'),
  allStickers: () => ImageDB.run('readonly', (s) => s.getAll(), 'stickers'),
  removeSticker: (id) => ImageDB.run('readwrite', (s) => s.delete(id), 'stickers'),
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片无法读取'));
    img.src = src;
  });
}

const bgImageCache = new Map();   // 图片 id → 已加载的 <img>，切换手账时不用重新读
async function getBgImage(id) {
  if (bgImageCache.has(id)) return bgImageCache.get(id);
  const rec = await ImageDB.get(id);
  if (!rec) return null;
  const img = await loadImage(rec.data);
  bgImageCache.set(id, img);
  return img;
}

/* ---------- 44. 画背景 ---------- */
function drawBackground(ctx, bg, img) {
  if (bg.type === 'image' && img) {
    ctx.fillStyle = '#fbf8f3';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    // 铺满整页（像 CSS 的 object-fit: cover），多出来的部分居中裁掉
    const s = Math.max(PAGE_W / img.naturalWidth, PAGE_H / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    ctx.drawImage(img, (PAGE_W - w) / 2, (PAGE_H - h) / 2, w, h);
    if (bg.fade) {                         // 淡化：盖一层半透明纸色，文字更清楚
      ctx.fillStyle = `rgba(251, 248, 243, ${bg.fade / 100})`;
      ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    }
    return;
  }
  const p = BG_PRESETS[bg.preset] || BG_PRESETS.lined;
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  p.draw?.(ctx);
}

// 取出这本手账的背景；图片被删掉或读不出来时退回“横线本”
async function resolveBg(j = current()) {
  const bg = currentBg(j);
  if (bg.type !== 'image') {
    const p = BG_PRESETS[bg.preset];
    await loadBgPreset(p);                          // 图案、插画要先加载好，导出时才不会缺
    return { bg, img: null };
  }
  try {
    const img = await getBgImage(bg.id);
    if (img) return { bg, img };
  } catch (e) { /* 读取失败，用默认背景 */ }
  return { bg: DEFAULT_BG, img: null };
}

const bgCanvas = $('#bgCanvas');
let bgToken = 0;   // 快速切换手账时，只画最后一次
async function renderBackground() {
  const token = ++bgToken;
  const { bg, img } = await resolveBg();
  if (token !== bgToken) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);   // 高清屏上画两倍，线条不糊
  bgCanvas.width = PAGE_W * dpr;
  bgCanvas.height = PAGE_H * dpr;
  const ctx = bgCanvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackground(ctx, bg, img);
}

/* ---------- 45. 背景面板 ---------- */
function setBackground(bg) {
  const j = current();
  j.background = bg;
  commit(j);
  renderBackground();
  renderBgPanel();
}

function renderBgPanel() {
  const bg = currentBg();
  const activeGroup = bgGroup || (bg.type === 'image' ? 'paper' : BG_PRESETS[bg.preset]?.group || 'paper');

  // 分组标签：本子 / 柔色 / 图案
  const tabs = $('#bgTabs');
  tabs.innerHTML = '';
  for (const [g, label] of Object.entries(BG_GROUPS)) {
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'cat-tab';
    const count = Object.values(BG_PRESETS).filter((p) => p.group === g).length;
    t.textContent = `${label} ${count}`;
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-selected', String(activeGroup === g));
    t.addEventListener('click', () => { bgGroup = g; renderBgPanel(); });
    tabs.appendChild(t);
  }

  const grid = $('#bgGrid');
  grid.innerHTML = '';
  for (const [key, p] of Object.entries(BG_PRESETS)) {
    if (p.group !== activeGroup) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bg-thumb';
    b.title = p.label;
    b.setAttribute('aria-pressed', String(bg.type !== 'image' && bg.preset === key));
    const c = document.createElement('canvas');     // 缩略图用同一个函数缩小画
    c.width = 80;                                   // 缩略图按当前纸张的比例画
    c.height = Math.round(80 * PAGE_H / PAGE_W);
    c.style.aspectRatio = `${PAGE_W} / ${PAGE_H}`;
    const cx = c.getContext('2d');
    // 图案缩小到 1/10 会淡得看不见，缩略图只截取左上角放大 2.5 倍，让纹理看得清
    const zoomThumb = p.pattern || p.group === 'paper' ? 2.5 : 1;   // 本子、图案缩小后太淡，只截左上角放大
    cx.scale((80 / PAGE_W) * zoomThumb, (c.height / PAGE_H) * zoomThumb);
    drawBackground(cx, { type: 'preset', preset: key });
    if (p.pattern || p.load) {                      // 图案、插画加载完再补画一次
      loadBgPreset(p).then(() => drawBackground(cx, { type: 'preset', preset: key }));
    }
    const name = document.createElement('span');
    name.textContent = p.label;
    b.append(c, name);
    b.addEventListener('click', () => setBackground({ type: 'preset', preset: key }));
    grid.appendChild(b);
  }

  const fadeRow = $('#bgFadeRow');
  fadeRow.hidden = bg.type !== 'image';
  if (bg.type === 'image') {
    $('#bgFade').value = bg.fade ?? 0;
    $('#bgFadeOut').textContent = `${bg.fade ?? 0}%`;
    paintRange($('#bgFade'));
  }
  renderBgUploads();
}

let uploadsToken = 0;
async function renderBgUploads() {
  const token = ++uploadsToken;
  let recs = [];
  try { recs = await ImageDB.all(); } catch (e) { /* 浏览器不支持 IndexedDB 时就不显示 */ }
  if (token !== uploadsToken) return;
  recs.sort((a, b) => b.createdAt - a.createdAt);
  const bg = currentBg();
  const box = $('#bgUploads');
  box.innerHTML = '';
  $('#bgUploadsWrap').hidden = recs.length === 0;
  for (const rec of recs) {
    const wrap = document.createElement('div');
    wrap.className = 'bg-upload';

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bg-thumb';
    b.title = rec.name || '我的图片';
    b.setAttribute('aria-pressed', String(bg.type === 'image' && bg.id === rec.id));
    const img = new Image();
    img.src = rec.thumb;
    img.style.aspectRatio = `${PAGE_W} / ${PAGE_H}`;
    img.alt = '';
    const name = document.createElement('span');
    setUserText(name, (rec.name || '图片').replace(/\.[^.]+$/, ''));
    b.append(img, name);
    b.addEventListener('click', () =>
      setBackground({ type: 'image', id: rec.id, fade: bg.type === 'image' ? (bg.fade ?? 15) : 15 }));

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'bg-del';
    del.textContent = '×';
    del.title = '删除这张图片';
    del.setAttribute('aria-label', `删除图片 ${name.textContent}`);
    del.addEventListener('click', () => deleteBgImage(rec));

    wrap.append(b, del);
    box.appendChild(wrap);
  }
}

async function deleteBgImage(rec) {
  const users = data.journals.filter((j) => j.background?.type === 'image' && j.background.id === rec.id);
  const ok = await confirmDialog({
    title: '删除这张背景图片？',
    text: users.length
      ? `有 ${users.length} 页手账在用它，删除后这些页会换回“横线本”背景。删除后无法恢复。`
      : '删除后无法恢复。',
    okText: '删除',
  });
  if (!ok) return;
  try { await ImageDB.remove(rec.id); } catch (e) { toast('删除失败，请再试一次'); return; }
  bgImageCache.delete(rec.id);
  users.forEach((j) => { j.background = DEFAULT_BG; });
  Store.save(data);
  renderBackground();
  renderBgPanel();
  toast('已删除图片');
}

// 淡化滑块
$('#bgFade').addEventListener('input', (e) => {
  const j = current();
  if (j.background?.type !== 'image') return;
  j.background.fade = +e.target.value;
  $('#bgFadeOut').textContent = `${e.target.value}%`;
  commit(j);
  renderBackground();
});

/* ---------- 46. 上传图片 ----------
   读取 → 压缩（缩到导出“高清”档够用的尺寸，转成 JPEG）→ 存进 IndexedDB → 设为这一页的背景。
   压缩后一张照片通常只有几百 KB。 */
function imageToDataUrl(img, s, quality) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * s));
  c.height = Math.max(1, Math.round(img.naturalHeight * s));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';                 // 透明 PNG 转 JPEG 时用白底
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

$('#bgUploadBtn').addEventListener('click', () => $('#bgFile').click());
$('#bgFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';                       // 清空，同一张图可以再选一次
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast('请选择图片文件（JPG、PNG、WebP）'); return; }
  toast('正在处理图片…');
  try {
    const url = URL.createObjectURL(file);
    let img;
    try { img = await loadImage(url); } finally { URL.revokeObjectURL(url); }
    const s = Math.min(1, Math.max((PAGE_W * 2) / img.naturalWidth, (PAGE_H * 2) / img.naturalHeight));
    const dataUrl = imageToDataUrl(img, s, 0.86);
    const thumb = imageToDataUrl(img, Math.min(1, 160 / Math.min(img.naturalWidth, img.naturalHeight)), 0.8);
    const rec = { id: uid(), name: file.name, data: dataUrl, thumb, createdAt: Date.now() };
    await ImageDB.put(rec);
    bgImageCache.set(rec.id, await loadImage(dataUrl));
    setBackground({ type: 'image', id: rec.id, fade: 15 });
    toast('已设为这一页的背景，可以用“图片淡化”让文字更清楚');
  } catch (err) {
    toast(err?.name === 'QuotaExceededError'
      ? '浏览器存储空间不够了，删掉几张旧图片再试'
      : '这张图片无法使用，换一张试试（iPhone 的 HEIC 照片请先转成 JPG）');
  }
});

/* ---------- 47. 纸张尺寸与方向 ----------
   每本手账记在 journal.page = { size: 'a4', landscape: false }。
   换尺寸后，跑到纸外的元素会被挪回纸里，不会“丢失”。 */
const sizeSelect = $('#pageSizeSelect');
for (const [key, s] of Object.entries(PAGE_SIZES)) sizeSelect.add(new Option(`${s.label}（${s.note}）`, key));

function applyPageSize(j = current()) {
  const s = PAGE_SIZES[j.page?.size] || PAGE_SIZES.a4;
  const land = !!j.page?.landscape;
  PAGE_W = land ? s.h : s.w;
  PAGE_H = land ? s.w : s.h;
  // 右页跟着纸张的比例变宽变窄；横着的纸用另一种排法：左页收窄，属性放到纸的下面
  document.documentElement.style.setProperty('--ar', String(PAGE_W / PAGE_H));   // 要写在 :root 上，书的尺寸在那里用它算
  document.body.classList.toggle('land', PAGE_W > PAGE_H);
  homeSlip();
  sizeSelect.value = j.page.size;
  $('#orientPortrait').setAttribute('aria-pressed', String(!land));
  $('#orientLandscape').setAttribute('aria-pressed', String(land));
  $('#pageSizeLabel').textContent = `${s.label}${land ? ' 横版' : ''} · ${s.note} · ${PAGE_W} × ${PAGE_H}`;
  fitPage();
}

// 属性面板的位置：竖版在左页下方，横版在右页纸的下面，手机上贴着底栏
function homeSlip() {
  const slip = $('#inspector');
  const home = isNarrow() ? $('.book') : document.body.classList.contains('land') ? $('.right') : $('#sidebar');
  if (slip.parentNode !== home) home.appendChild(slip);
}
PHONE_MQ.addEventListener('change', () => { homeSlip(); syncSlip(); fitPage(); });

function setPageSize(patch) {
  const j = current();
  j.page = { ...j.page, ...patch };
  const { header, ...pageNoHeader } = j.page;   // 只记尺寸和方向（旧数据里可能还有 header 字段，不带过去）
  settings().lastPage = pageNoHeader;
  applyPageSize(j);
  // 把超出新纸张的元素挪回来（至少留 40px 在纸上，方便拖回）
  for (const it of j.elements) {
    it.x = clamp(it.x, 40 - elWidth(it), PAGE_W - 40);
    it.y = clamp(it.y, 40 - elHeight(it), PAGE_H - 40);
  }
  commit(j);
  zoom = 'fit';
  fitPage();
  renderElements();
  renderBackground();
  renderBgPanel();
  toast(`纸张已换成 ${PAGE_SIZES[j.page.size].label}${j.page.landscape ? ' 横版' : ''}`);
}
sizeSelect.addEventListener('change', () => setPageSize({ size: sizeSelect.value }));
$('#orientPortrait').addEventListener('click', () => current().page.landscape && setPageSize({ landscape: false }));
$('#orientLandscape').addEventListener('click', () => !current().page.landscape && setPageSize({ landscape: true }));

/* ---------- 48. 浮动工具条 ----------
   选中元素后在它上方出现：复制 +1、水平翻转、上移/下移/置顶/置底、固定、删除。
   工具条放在纸面里，用 --inv 抵消缩放，所以放大缩小画布时它在屏幕上大小不变。 */
// 注意不能叫 toolbar：window.toolbar 是浏览器自带的属性，会混淆
const elToolbar = $('#elToolbar');
const svgIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TB_ICONS = {
  dup:    svgIcon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  flip:   svgIcon('<path d="M12 3v18"/><path d="M9 7 4 17h5z"/><path d="M15 7l5 10h-5z"/>'),
  up:     svgIcon('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down:   svgIcon('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  top:    svgIcon('<path d="M5 4h14M12 20V9M7 13l5-5 5 5"/>'),
  bottom: svgIcon('<path d="M5 20h14M12 4v11M7 11l5 5 5-5"/>'),
  lock:   svgIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  unlock: svgIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'),
  del:    svgIcon('<path d="M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3"/>'),
};

function renderToolbar() {
  const item = selectedId ? findEl(selectedId) : null;
  if (!item || editingId) { elToolbar.hidden = true; return; }
  const arr = current().elements;
  const i = arr.indexOf(item);
  const isTop = i === arr.length - 1, isBottom = i === 0;
  const locked = !!item.locked;
  const buttons = [
    ['dup', '复制一份（Ctrl/⌘+D）', `${TB_ICONS.dup}<span>+1</span>`],
    item.type === 'text' ? null : ['flip', '水平翻转', TB_ICONS.flip, locked, !!item.flip],
    'sep',
    ['up', isTop ? '已经在最上层了' : '上移一层（Ctrl/⌘+]）', TB_ICONS.up, isTop],
    ['down', isBottom ? '已经在最下层了' : '下移一层（Ctrl/⌘+[）', TB_ICONS.down, isBottom],
    ['top', '置顶（Ctrl/⌘+Shift+]）', TB_ICONS.top, isTop],
    ['bottom', '置底（Ctrl/⌘+Shift+[）', TB_ICONS.bottom, isBottom],
    'sep',
    ['lock', locked ? '已固定，点一下解除（Ctrl/⌘+L）' : '固定位置，防止误拖（Ctrl/⌘+L）', locked ? TB_ICONS.lock : TB_ICONS.unlock, false, locked],
    ['del', locked ? '已固定，先解除才能删除' : '删除（Delete）', TB_ICONS.del, locked],
  ];
  elToolbar.innerHTML = '';
  for (const b of buttons) {
    if (!b) continue;
    if (b === 'sep') { elToolbar.insertAdjacentHTML('beforeend', '<span class="tb-sep" aria-hidden="true"></span>'); continue; }
    const [act, title, html, disabled, pressed] = b;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tb-btn' + (act === 'del' ? ' danger' : '');
    btn.dataset.act = act;
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = html;
    btn.disabled = !!disabled;
    if (act === 'flip' || act === 'lock') btn.setAttribute('aria-pressed', String(!!pressed));
    elToolbar.appendChild(btn);
  }
  elToolbar.hidden = false;
  positionToolbar();
}

// 元素在纸面上的外框（贴纸旋转后外框会变大）
function elBounds(item) {
  if (item.type === 'text') {
    const h = elNodes.get(item.id)?.offsetHeight || 40;
    const t = ((item.rot || 0) * Math.PI) / 180;
    const halfH = (Math.abs(Math.sin(t)) * item.w + Math.abs(Math.cos(t)) * h) / 2;
    const cy = item.y + h / 2;
    return { cx: item.x + item.w / 2, top: cy - halfH, bottom: cy + halfH, extra: 44 };   // extra：旋转拖柄
  }
  const t = ((item.rot || 0) * Math.PI) / 180;
  const half = (item.size / 2) * (Math.abs(Math.cos(t)) + Math.abs(Math.sin(t)));
  const cy = item.y + item.size / 2;
  return { cx: item.x + item.size / 2, top: cy - half, bottom: cy + half, extra: 44 };   // extra：给旋转拖柄留位置
}

function positionToolbar() {
  if (!elToolbar || elToolbar.hidden) return;
  const item = selectedId ? findEl(selectedId) : null;
  if (!item) return;
  const inv = 1 / scale;
  const b = elBounds(item);
  const height = 46 * inv;
  let top = b.top - (14 + b.extra) * inv;
  let place = 'above';
  if (top - height < 0) { top = b.bottom + 14 * inv; place = 'below'; }   // 上面放不下就放到下面
  const half = (elToolbar.offsetWidth * inv) / 2;
  const left = clamp(b.cx, half + 4 * inv, Math.max(half + 4 * inv, PAGE_W - half - 4 * inv));
  elToolbar.style.left = `${left}px`;
  elToolbar.style.top = `${top}px`;
  elToolbar.dataset.place = place;
}

// 工具条按钮、属性面板按钮、快捷键都走这里
function elementAction(act, id) {
  const item = findEl(id);
  if (!item) return;
  if (act === 'dup') return duplicate(id);
  if (act === 'lock') {
    item.locked = !item.locked;
    commit();
    refreshSelection();
    renderInspector();
    toast(item.locked ? '已固定：不能拖动、缩放、旋转和删除' : '已解除固定');
    return;
  }
  if (act === 'flip') {
    if (item.locked) { toast('这个元素已固定，先解除才能翻转'); return; }
    item.flip = !item.flip;
    commit();
    const node = elNodes.get(id);
    if (node) applyStickerStyle(node, item);
    renderToolbar();
    renderInspector();                   // “翻转”按钮的按下状态
    return;
  }
  if (act === 'del') {
    if (item.locked) { toast('这个元素已固定，先解除才能删除'); return; }
    return removeElement(id);
  }
  if (['up', 'down', 'top', 'bottom'].includes(act)) {
    const arr = current().elements;
    const i = arr.indexOf(item);
    if ((act === 'up' || act === 'top') && i === arr.length - 1) { toast('已经在最上层了'); return; }
    if ((act === 'down' || act === 'bottom') && i === 0) { toast('已经在最下层了'); return; }
    arrange(id, act);
    toast({ up: '上移了一层', down: '下移了一层', top: '已放到最上层', bottom: '已放到最下层' }[act]);
  }
}

elToolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
elToolbar.addEventListener('click', (e) => {
  const btn = e.target.closest('.tb-btn');
  if (btn && !btn.disabled && selectedId) elementAction(btn.dataset.act, selectedId);
});

/* ---------- 24. 按钮入口 ---------- */
$('#addTextSide').addEventListener('click', () => { setSidebar(false); addText(); });
$('#titleBtn').addEventListener('click', () => { setSideTab('journal'); setSidebar(true); });
$('#inspectorClose').addEventListener('click', () => select(null));

// 电脑上属性面板可以收成一条，给贴纸让出地方；手机上没有这个按钮
const INSPECTOR_KEY = 'littledays.inspectorCollapsed';
function setInspectorCollapsed(collapsed) {
  document.body.classList.toggle('inspector-collapsed', collapsed);
  $('#inspectorCollapse').setAttribute('aria-expanded', String(!collapsed));
  $('#inspectorOpen').setAttribute('aria-expanded', String(!collapsed));
  try { localStorage.setItem(INSPECTOR_KEY, collapsed ? '1' : '0'); } catch (e) { /* 存不了也没关系 */ }
}
$('#inspectorCollapse').addEventListener('click', () => setInspectorCollapsed(true));
$('#inspectorOpen').addEventListener('click', () => setInspectorCollapsed(false));
setInspectorCollapsed((() => { try { return localStorage.getItem(INSPECTOR_KEY) === '1'; } catch (e) { return false; } })());

/* ---------- 49. 书口索引 ----------
   左页分成 贴纸 / 画布 / 工具 / 手账 四块，一次只显示一块；记住上次停在哪一块。 */
const SIDE_TAB_KEY = 'littledays.sidetab';
function setSideTab(tab) {
  document.querySelectorAll('#sideTabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  document.querySelectorAll('#sidebar [data-panel]').forEach((s) => { s.hidden = s.dataset.panel !== tab; });
  try { localStorage.setItem(SIDE_TAB_KEY, tab); } catch (e) { /* 存不了也没关系 */ }
}
document.querySelectorAll('#sideTabs [data-tab]').forEach((b) => b.addEventListener('click', () => {
  // 手机：点正开着的那个索引 = 收起面板
  const same = b.getAttribute('aria-selected') === 'true' && document.body.classList.contains('sidebar-open');
  setSideTab(b.dataset.tab);
  if (isNarrow() && same) dismissSidebar(); else setSidebar(true);
}));
setSideTab((() => { try { return localStorage.getItem(SIDE_TAB_KEY); } catch (e) { return null; } })() || 'stickers');

// 手机顶栏的“…”菜单：清空、音乐、个人中心、缩放。点里面的按钮（缩放除外）或点外面都会收起
const moreBtn = $('#moreBtn'), moreMenu = $('#moreMenu');
function toggleMore(open) {
  moreMenu.classList.toggle('is-open', open);
  moreBtn.setAttribute('aria-expanded', String(open));
}
moreBtn.addEventListener('click', () => toggleMore(!moreMenu.classList.contains('is-open')));
moreMenu.addEventListener('click', (e) => { if (!e.target.closest('.zoom')) toggleMore(false); });
document.addEventListener('pointerdown', (e) => { if (!moreMenu.contains(e.target) && !moreBtn.contains(e.target)) toggleMore(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMore(false); });

/* ============================================================
   背景音乐：八音盒
   ============================================================
   不用音频文件，用 Web Audio 现场合成：每个音是几个正弦波叠在一起、很快衰减，
   再加一点混响，听起来像八音盒的金属簧片。离线也能用，没有版权问题（曲子都是公有领域的老歌）。
   浏览器规定：用户点过页面之后才能出声，所以“开着”的状态会在第一次点击时才真正开始播放。 */

/* ---------- 50. 曲谱 ---------- */
const NOTE_INDEX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
function noteFreq(n) {
  const m = n.match(/^([A-G]#?)(\d)$/);
  const midi = (+m[2] + 1) * 12 + NOTE_INDEX[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}
// 曲谱写法：“音名:拍数”，不写拍数就是 1 拍；R 表示休止
const parseScore = (str) => str.trim().split(/\s+/).map((t) => {
  const [n, d] = t.split(':');
  return [n, d ? +d : 1];
});
// 伴奏：每个和弦 2 拍，弹“根音 + 五度”两下，像八音盒低音区的拨奏
const CHORD_NOTES = { C: ['C3', 'G3'], F: ['F3', 'C4'], G: ['G3', 'D4'], D: ['D3', 'A3'], Am: ['A2', 'E3'] };
const bassFromChords = (str) => str.trim().split(/\s+/).flatMap((c) => CHORD_NOTES[c].map((n) => [n, 1]));

const TWINKLE_A = 'C5 C5 G5 G5 A5 A5 G5:2 F5 F5 E5 E5 D5 D5 C5:2';
const TWINKLE_B = 'G5 G5 F5 F5 E5 E5 D5:2';
const ODE_A = 'E5 E5 F5 G5 G5 F5 E5 D5 C5 C5 D5 E5';
const JINGLE_A = 'E5 E5 E5:2 E5 E5 E5:2 E5 G5 C5:1.5 D5:0.5 E5:4';
const MUSIC_TRACKS = {
  twinkle: {
    label: '小星星', bpm: 92,
    melody: parseScore(`${TWINKLE_A} ${TWINKLE_B} ${TWINKLE_B} ${TWINKLE_A}`),
    bass: bassFromChords('C C F C F C G C C F C G C F C G C C F C F C G C'),
  },
  ode: {
    label: '欢乐颂', bpm: 100,
    melody: parseScore(`${ODE_A} E5:1.5 D5:0.5 D5:2 ${ODE_A} D5:1.5 C5:0.5 C5:2 `
      + `D5 D5 E5 C5 D5 E5:0.5 F5:0.5 E5 C5 D5 E5:0.5 F5:0.5 E5 D5 C5 D5 G4:2 ${ODE_A} D5:1.5 C5:0.5 C5:2`),
    bass: bassFromChords('C C G G C C G G C C G G C C G C G C G C G C C G C C G G C C G C'),
  },
  elise: {
    label: '致爱丽丝', bpm: 84,
    melody: parseScore('E5:0.5 D#5:0.5 E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 A4:1.5 C4:0.5 E4:0.5 A4:0.5 B4:1.5 '
      + 'E4:0.5 G#4:0.5 B4:0.5 C5:1.5 E4:0.5 E5:0.5 D#5:0.5 E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 A4:1.5 '
      + 'C4:0.5 E4:0.5 A4:0.5 B4:1.5 E4:0.5 C5:0.5 B4:0.5 A4:3'),
    bass: [],
  },
  jingle: {
    label: '铃儿响叮当', bpm: 120,
    melody: parseScore(`${JINGLE_A} F5 F5 F5:1.5 F5:0.5 F5 E5 E5 E5:0.5 E5:0.5 E5 D5 D5 E5 D5:2 G5:2 `
      + `${JINGLE_A} F5 F5 F5 F5 F5 E5 E5 E5:0.5 E5:0.5 G5 G5 F5 D5 C5:4`),
    bass: bassFromChords('C C C C C C C C F F C C D D G G C C C C C C C C F F C C G G C C'),
  },
};

function musicSettings() {
  const st = settings();
  st.music = { on: true, vol: 40, track: 'twinkle', ...(st.music || {}) };
  if (!MUSIC_TRACKS[st.music.track]) st.music.track = 'twinkle';
  return st.music;
}

/* ---------- 51. 八音盒合成器 ---------- */
const MusicBox = {
  ctx: null, master: null, bus: null,
  timer: null, playing: false,
  events: [], idx: 0, loopStart: 0, loopLen: 0,

  // 第一次播放时才创建音频环境（浏览器要求在用户点击之后）
  ensure() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    // 混响：用一段逐渐变小的噪声当“房间回声”，让声音更像在木盒子里响
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.28;
    const dry = ctx.createGain(); dry.gain.value = 0.8;
    this.bus = ctx.createGain();
    this.bus.connect(dry).connect(this.master);
    this.bus.connect(reverb).connect(wet).connect(this.master);
    return true;
  },

  // 一个八音盒音：基音 + 几个泛音，起音很快、余音慢慢消失；高泛音消失得更快
  pluck(freq, t, vel) {
    const ctx = this.ctx;
    for (const [ratio, amp, decay] of [[1, 1, 1.9], [2, 0.32, 1.1], [3.01, 0.12, 0.6], [4.2, 0.06, 0.35]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel * amp, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(g).connect(this.bus);
      osc.start(t);
      osc.stop(t + decay + 0.05);
    }
  },

  // 把一首曲子展开成按时间排好的音符列表
  load(key) {
    const tr = MUSIC_TRACKS[key];
    const beat = 60 / tr.bpm;
    const evs = [];
    const lay = (seq, vel) => {
      let t = 0;
      for (const [n, d] of seq) {
        if (n !== 'R') evs.push({ t: t * beat, f: noteFreq(n), v: vel });
        t += d;
      }
      return t * beat;
    };
    const len = Math.max(lay(tr.melody, 0.5), lay(tr.bass, 0.16));
    evs.sort((a, b) => a.t - b.t);
    this.events = evs;
    this.loopLen = len + beat * 2;           // 每遍之间停 2 拍，像发条转完一圈
  },

  start(key) {
    if (!this.ensure()) return false;
    this.ctx.resume();
    this.stopTimer();
    this.load(key);
    this.idx = 0;
    this.loopStart = this.ctx.currentTime + 0.15;
    this.playing = true;
    this.setVolume(musicSettings().vol, 0.6);
    // 每 50ms 把接下来 0.3 秒要响的音排进计划
    this.timer = setInterval(() => this.tick(), 50);
    this.tick();
    return true;
  },

  tick() {
    const ahead = this.ctx.currentTime + 0.3;
    while (true) {
      if (this.idx >= this.events.length) { this.idx = 0; this.loopStart += this.loopLen; }
      const e = this.events[this.idx];
      const t = this.loopStart + e.t;
      if (t > ahead) break;
      if (t >= this.ctx.currentTime - 0.05) this.pluck(e.f, t, e.v);
      this.idx++;
    }
  },

  stopTimer() { clearInterval(this.timer); this.timer = null; },

  stop() {
    this.playing = false;
    this.stopTimer();
    if (this.ctx) this.setVolume(0, 0.3);
  },

  // 音量 0–100，按平方曲线换算，小音量时也能细调
  setVolume(vol, fade = 0.08) {
    if (!this.master) return;
    const g = Math.pow(vol / 100, 2) * 0.9;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(g, now, fade / 3);
  },
};

/* ---------- 52. 音乐面板 ---------- */
const musicBtn = $('#musicBtn');
const musicPanel = $('#musicPanel');

function renderMusicPanel() {
  const m = musicSettings();
  $('#musicToggle').setAttribute('aria-checked', String(m.on));
  $('#musicVol').value = m.vol;
  $('#musicVolOut').textContent = `${m.vol}%`;
  paintRange($('#musicVol'));
  const box = $('#musicTracks');
  box.innerHTML = '';
  for (const [key, tr] of Object.entries(MUSIC_TRACKS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'track-btn';
    b.textContent = tr.label;
    b.setAttribute('aria-pressed', String(m.track === key));
    b.addEventListener('click', () => {
      const now = musicSettings();               // 每次都要重新取：调过音量以后，画面板时的那个 m 已经是旧的
      now.track = key;
      now.on = true;                             // 选了曲目就直接开始播放
      Store.save(data);
      MusicBox.start(key);
      renderMusicPanel();
    });
    box.appendChild(b);
  }
  musicBtn.classList.toggle('is-playing', MusicBox.playing);
  musicBtn.title = MusicBox.playing ? `背景音乐：${MUSIC_TRACKS[m.track].label}（点击设置）` : '背景音乐（已关闭）';
}

function setMusicOn(on) {
  const m = musicSettings();
  m.on = on;
  Store.save(data);
  if (on) MusicBox.start(m.track); else MusicBox.stop();
  renderMusicPanel();
}

function toggleMusicPanel(open = musicPanel.hidden) {
  musicPanel.hidden = !open;
  musicBtn.setAttribute('aria-expanded', String(open));
  if (open) renderMusicPanel();
}
musicBtn.addEventListener('click', () => toggleMusicPanel());
$('#musicToggle').addEventListener('click', () => setMusicOn(!musicSettings().on));
$('#musicVol').addEventListener('input', (e) => {
  const m = musicSettings();
  m.vol = +e.target.value;
  $('#musicVolOut').textContent = `${m.vol}%`;
  if (m.vol > 0 && !MusicBox.playing && m.on) MusicBox.start(m.track);
  MusicBox.setVolume(m.vol);
});
$('#musicVol').addEventListener('change', () => Store.save(data));
// 点面板外面、按 Esc 都收起面板
document.addEventListener('pointerdown', (e) => {
  if (!musicPanel.hidden && !musicPanel.contains(e.target) && !musicBtn.contains(e.target)) toggleMusicPanel(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !musicPanel.hidden) toggleMusicPanel(false); });

// 上次是开着的：等用户第一次点击或按键时开始播放（浏览器不允许自动出声）
if (musicSettings().on) {
  const kick = () => {
    if (musicSettings().on && !MusicBox.playing) { MusicBox.start(musicSettings().track); renderMusicPanel(); }
  };
  document.addEventListener('pointerdown', kick, { once: true, capture: true });
  document.addEventListener('keydown', kick, { once: true, capture: true });
}
// 切到别的标签页时暂停，回来再继续
document.addEventListener('visibilitychange', () => {
  if (!MusicBox.ctx) return;
  if (document.hidden) MusicBox.ctx.suspend();
  else if (MusicBox.playing) MusicBox.ctx.resume();
});
renderMusicPanel();

/* ============================================================
   自己上传贴纸：选图片 → 裁剪（自由 / 正方形 / 圆形，可去白底）→ 存进素材库“我的上传”
   ============================================================ */

/* ---------- 53. 裁剪工具（上传贴纸、换头像共用） ---------- */
const cropModal = $('#cropModal');
const cropStage = $('#cropStage');
const cropImg = $('#cropImg');
const cropBoxEl = $('#cropBox');
const Crop = { box: null, shape: 'free', resolve: null, opts: null, drag: null, previewQueued: false };

function cropShowModal(show) {
  cropModal.classList.toggle('hidden', !show);
  cropModal.classList.toggle('flex', show);
}

function cropRender() {
  const b = Crop.box;
  Object.assign(cropBoxEl.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  cropBoxEl.classList.toggle('is-circle', Crop.shape === 'circle');
  if (!Crop.previewQueued) {                // 预览一帧最多更新一次，拖动时不卡
    Crop.previewQueued = true;
    requestAnimationFrame(() => {
      Crop.previewQueued = false;
      const r = cropResult(180);
      $('#cropPreview').src = r.dataUrl;
    });
  }
}

// 形状改成正方形 / 圆形时，把框变成正方形（以中心为准）
function cropSetShape(shape) {
  Crop.shape = shape;
  document.querySelectorAll('#cropShapes [data-shape]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shape === shape)));
  if (shape !== 'free' && Crop.box) {
    const b = Crop.box;
    const side = Math.min(b.w, b.h);
    Crop.box = { x: b.x + (b.w - side) / 2, y: b.y + (b.h - side) / 2, w: side, h: side };
  }
  if (Crop.box) cropRender();
}

/* 去白底：从图片四周往里“漫水”，把连在边上的白色都变透明（中间的白色不受影响） */
function removeWhiteBackground(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const whiteish = (i) => d[i] > 222 && d[i + 1] > 222 && d[i + 2] > 222
    && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 28;
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop();
    if (seen[p]) continue;
    seen[p] = 1;
    if (!whiteish(p * 4)) continue;
    d[p * 4 + 3] = 0;
    const x = p % w, y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  // 边缘柔和一点：挨着透明区的浅色像素变成半透明，不留白边
  for (let p = 0; p < w * h; p++) {
    if (d[p * 4 + 3] === 0) continue;
    const x = p % w;
    const near = (x > 0 && d[(p - 1) * 4 + 3] === 0) || (x < w - 1 && d[(p + 1) * 4 + 3] === 0)
      || (p >= w && d[(p - w) * 4 + 3] === 0) || (p < w * (h - 1) && d[(p + w) * 4 + 3] === 0);
    if (near && d[p * 4] > 200 && d[p * 4 + 1] > 200 && d[p * 4 + 2] > 200) d[p * 4 + 3] = 110;
  }
  ctx.putImageData(img, 0, 0);
}

// 按当前框把原图裁出来（按原图分辨率，最长边不超过 maxSide）
function cropResult(maxSide = Crop.opts?.maxSide || 600) {
  const k = cropImg.naturalWidth / cropImg.clientWidth;      // 屏幕像素 → 原图像素
  const b = Crop.box;
  const sw = b.w * k, sh = b.h * k;
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * s)), h = Math.max(1, Math.round(sh * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (Crop.shape === 'circle') {
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.clip();
  }
  ctx.drawImage(cropImg, b.x * k, b.y * k, sw, sh, 0, 0, w, h);
  if (Crop.opts?.removeWhite !== false && $('#cropRemoveWhite').checked) removeWhiteBackground(ctx, w, h);
  // 优先存 webp（带透明、体积小）；浏览器不支持时用 png
  let url = c.toDataURL('image/webp', 0.9);
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/png');
  return { dataUrl: url, w, h };
}

/* 拖动裁剪框：拖中间移动，拖四个角改大小；正方形、圆形时保持 1:1 */
cropBoxEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  cropBoxEl.setPointerCapture(e.pointerId);
  Crop.drag = { h: e.target.dataset.h || 'move', sx: e.clientX, sy: e.clientY, b: { ...Crop.box } };
});
cropBoxEl.addEventListener('pointermove', (e) => {
  const dr = Crop.drag;
  if (!dr) return;
  const W = cropImg.clientWidth, H = cropImg.clientHeight, MIN = 24;
  const dx = e.clientX - dr.sx, dy = e.clientY - dr.sy;
  let { x, y, w, h } = dr.b;
  if (dr.h === 'move') {
    x = clamp(x + dx, 0, W - w);
    y = clamp(y + dy, 0, H - h);
  } else {
    const left = dr.h.includes('w'), top = dr.h.includes('n');
    let nw = clamp(w + (left ? -dx : dx), MIN, left ? x + w : W - x);
    let nh = clamp(h + (top ? -dy : dy), MIN, top ? y + h : H - y);
    if (Crop.shape !== 'free') {                         // 1:1：取两边里较小的上限
      const maxSide = Math.min(left ? x + w : W - x, top ? y + h : H - y);
      nw = nh = clamp(Math.max(nw, nh), MIN, maxSide);
    }
    if (left) x = x + w - nw;
    if (top) y = y + h - nh;
    w = nw; h = nh;
  }
  Crop.box = { x, y, w, h };
  cropRender();
});
const cropEndDrag = () => { Crop.drag = null; };
cropBoxEl.addEventListener('pointerup', cropEndDrag);
cropBoxEl.addEventListener('pointercancel', cropEndDrag);

document.querySelectorAll('#cropShapes [data-shape]').forEach((b) => b.addEventListener('click', () => cropSetShape(b.dataset.shape)));
$('#cropRemoveWhite').addEventListener('change', () => cropRender());

function cropClose(result) {
  cropShowModal(false);
  const r = Crop.resolve;
  Crop.resolve = null;
  if (r) r(result);
}
$('#cropCancel').addEventListener('click', () => cropClose(null));
cropModal.addEventListener('click', (e) => { if (e.target === cropModal) cropClose(null); });
$('#cropOk').addEventListener('click', () => {
  const res = cropResult();
  cropClose({ ...res, name: $('#cropName').value.trim() });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !cropModal.classList.contains('hidden')) cropClose(null); });

/* 打开裁剪工具，返回 Promise：确定 → { dataUrl, w, h, name }，取消 → null
   opts：title 标题、okText 按钮字、shapes 可选形状、shape 默认形状、nameField 是否填名字、
         name 默认名字、removeWhite 是否显示“去白底”、maxSide 输出最长边 */
async function openCropper(src, opts = {}) {
  Crop.opts = { shapes: ['free', 'square', 'circle'], shape: 'free', nameField: true, removeWhite: true, ...opts };
  $('#cropTitle').textContent = opts.title || '裁剪贴纸';
  $('#cropOk').textContent = opts.okText || '加入素材库';
  $('#cropNameRow').hidden = !Crop.opts.nameField;
  $('#cropName').value = opts.name || '';
  $('#cropWhiteRow').hidden = !Crop.opts.removeWhite;
  $('#cropRemoveWhite').checked = false;
  document.querySelectorAll('#cropShapes [data-shape]').forEach((b) => { b.hidden = !Crop.opts.shapes.includes(b.dataset.shape); });
  $('#cropShapeRow').hidden = Crop.opts.shapes.length < 2;
  cropImg.src = src;
  await cropImg.decode();
  cropShowModal(true);
  await new Promise((r) => requestAnimationFrame(r));          // 等图片按大小排好，再放裁剪框
  const W = cropImg.clientWidth, H = cropImg.clientHeight;
  Crop.box = { x: W * 0.08, y: H * 0.08, w: W * 0.84, h: H * 0.84 };
  cropSetShape(Crop.opts.shape);
  return new Promise((resolve) => { Crop.resolve = resolve; });
}

/* ---------- 54. “我的上传”贴纸 ---------- */
function registerUserSticker(rec) {
  STICKERS[`user-${rec.id}`] = {
    kind: `user-${rec.id}`, cat: 'upload', label: rec.name || '我的贴纸', en: 'my upload',
    svg: rasterSvg(rec.data, rec.w, rec.h), set: 'mine', user: true,
  };
}

// 启动时从 IndexedDB 读出来；读完再画一遍纸面（旧页面上贴过的自己的贴纸这时才显示）
async function loadUserStickers() {
  try {
    const recs = await ImageDB.allStickers();
    recs.sort((a, b) => a.createdAt - b.createdAt).forEach(registerUserSticker);
    if (recs.length) { renderStickerLibrary(); renderElements(); }
  } catch (e) { /* 浏览器不支持 IndexedDB 时就没有“我的上传” */ }
}

$('#stickerUploadBtn').addEventListener('click', () => $('#stickerFile').click());
$('#stickerFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast('请选择图片文件（JPG、PNG、WebP）'); return; }
  const url = URL.createObjectURL(file);
  try {
    const res = await openCropper(url, { name: file.name.replace(/\.[^.]+$/, '').slice(0, 20) });
    if (!res) return;
    const rec = { id: uid(), name: res.name || '我的贴纸', data: res.dataUrl, w: res.w, h: res.h, createdAt: Date.now() };
    await ImageDB.putSticker(rec);
    registerUserSticker(rec);
    stickerCat = 'upload';
    stickerQuery = '';
    $('#stickerSearch').value = '';
    renderStickerLibrary();
    toast(`已加入素材库「我的上传」：${rec.name}，点一下就能贴到纸上`);
  } catch (err) {
    toast(err?.name === 'QuotaExceededError' ? '浏览器存储空间不够了，删掉几张旧贴纸再试' : '这张图片无法使用，换一张试试（iPhone 的 HEIC 照片请先转成 JPG）');
  } finally {
    URL.revokeObjectURL(url);
  }
});

async function deleteUserSticker(kind) {
  const s = STICKERS[kind];
  if (!s) return;
  const used = data.journals.reduce((n, j) => n + j.elements.filter((e) => e.kind === kind).length, 0);
  const ok = await confirmDialog({
    title: '删除这张贴纸？',
    text: used ? `「${s.label}」已经贴在纸上 ${used} 处，删除后这些也会一起去掉。删除后无法恢复。` : `「${s.label}」会从素材库删除，删除后无法恢复。`,
    okText: '删除',
  });
  if (!ok) return;
  try { await ImageDB.removeSticker(kind.slice(5)); } catch (e) { toast('删除失败，请再试一次'); return; }
  delete STICKERS[kind];
  for (const j of data.journals) j.elements = j.elements.filter((e) => e.kind !== kind);
  Store.save(data);
  renderStickerLibrary();
  renderElements();
  renderInspector();
  toast('已删除');
}
loadUserStickers();

/* ============================================================
   个人中心：头像、昵称、签名、我的记录、音乐设置、数据备份
   ============================================================
   网站没有服务器，“个人资料”和手账一样只存在这个浏览器里（settings.profile）。 */

/* ---------- 55. 资料与头像 ---------- */
const profileModal = $('#profileModal');
function profile() {
  const st = settings();
  st.profile = { name: '', bio: '', avatar: '', ...(st.profile || {}) };
  return st.profile;
}

// 头像：有照片显示照片，没有就显示名字的第一个字（没有名字显示“我”）
function paintAvatar(el) {
  const p = profile();
  if (p.avatar) {
    el.style.backgroundImage = `url("${p.avatar}")`;
    setUserText(el, '');
  } else {
    el.style.backgroundImage = '';
    setUserText(el, Array.from((p.name || '我').trim() || '我')[0]);
  }
}
function renderProfileButton() {
  paintAvatar($('#profileFace'));
  const p = profile();
  $('#profileBtn').title = p.name ? `${p.name} · 个人中心` : '个人中心';
}

/* ---------- 56. 我的记录（统计） ---------- */
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function renderProfileStats() {
  const js = data.journals;
  const els = js.flatMap((j) => j.elements);
  const words = els.filter((e) => e.type === 'text').reduce((n, e) => n + (e.text.match(WORD_RE_COUNT)?.length || 0), 0);
  const stickers = els.filter((e) => e.type !== 'text').length;

  // 连续记录：从今天（今天还没写就从昨天）往前数，每天都有新建手账就算连续
  const days = new Set(js.map((j) => dayKey(j.createdAt)));
  let streak = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }

  const cards = [
    [js.length, '本手账'],
    [stickers, '张贴纸和印章'],
    [words, '个英文单词'],
    [streak, '天连续记录'],
  ];
  $('#profileStats').innerHTML = '';
  for (const [n, label] of cards) {
    const c = document.createElement('div');
    c.className = 'stat-card';
    c.innerHTML = `<b>${n}</b><span>${label}</span>`;
    $('#profileStats').appendChild(c);
  }

  // 心情分布
  const moodBox = $('#profileMoods');
  moodBox.innerHTML = '';
  const counts = {};
  js.forEach((j) => { if (MOODS[j.mood]) counts[j.mood] = (counts[j.mood] || 0) + 1; });
  moodBox.append('心情：');
  if (!Object.keys(counts).length) moodBox.append('还没有打过卡（在“工具”里的心情打卡）');
  for (const [k, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    const s = document.createElement('span');
    s.className = 'mood-n';
    s.innerHTML = `<span class="mood-dot" style="background:${MOODS[k].color}"></span>`;
    s.append(`${MOODS[k].label} ${n}`);
    moodBox.appendChild(s);
  }

  // 最常用的 3 张贴纸
  const topBox = $('#profileTopStickers');
  topBox.innerHTML = '';
  const use = {};
  els.forEach((e) => { if (e.type === 'sticker' && STICKERS[e.kind]) use[e.kind] = (use[e.kind] || 0) + 1; });
  const top = Object.entries(use).sort((a, b) => b[1] - a[1]).slice(0, 3);
  topBox.append('最常用的贴纸：');
  if (!top.length) topBox.append('还没有贴过贴纸');
  for (const [kind, n] of top) {
    const s = document.createElement('span');
    s.className = 'top-sticker';
    const img = new Image();
    img.src = svgDataUrl(STICKERS[kind].svg);
    img.alt = '';
    const t = document.createElement('span');
    setUserText(t, `${STICKERS[kind].label} ×${n}`);
    s.append(img, t);
    topBox.appendChild(s);
  }

  const first = Math.min(...js.map((j) => j.createdAt));
  const passed = Math.floor((Date.now() - first) / 86400000) + 1;
  $('#profileSince').textContent = `从 ${dayKey(first)} 开始记录，已经第 ${passed} 天`;
}

function openProfile() {
  if (editingId) finishEdit();
  select(null);
  const p = profile();
  $('#profileName').value = p.name;
  $('#profileBio').value = p.bio;
  fitUserFont($('#profileName'));
  fitUserFont($('#profileBio'));
  paintAvatar($('#profileAvatar'));
  renderProfileStats();
  profileModal.classList.remove('hidden');
  profileModal.classList.add('flex');
}
function closeProfile() {
  profileModal.classList.add('hidden');
  profileModal.classList.remove('flex');
}

$('#profileBtn').addEventListener('click', openProfile);
$('#profileClose').addEventListener('click', closeProfile);
profileModal.addEventListener('click', (e) => { if (e.target === profileModal) closeProfile(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !profileModal.classList.contains('hidden') && cropModal.classList.contains('hidden')
      && $('#confirmModal').classList.contains('hidden')) closeProfile();
});
for (const [id, key] of [['#profileName', 'name'], ['#profileBio', 'bio']]) {
  $(id).addEventListener('input', (e) => {
    profile()[key] = e.target.value;
    Store.save(data);
    if (key === 'name') { renderProfileButton(); if (!profile().avatar) paintAvatar($('#profileAvatar')); }
  });
}

// 换头像：选图片 → 圆形裁剪 → 存成 256px 的小图
$('#profileAvatar').addEventListener('click', () => $('#avatarFile').click());
$('#avatarFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast('请选择图片文件（JPG、PNG、WebP）'); return; }
  const url = URL.createObjectURL(file);
  try {
    const res = await openCropper(url, {
      title: '裁剪头像', okText: '用作头像', shapes: ['circle'], shape: 'circle', nameField: false, removeWhite: false, maxSide: 256,
    });
    if (!res) return;
    profile().avatar = res.dataUrl;
    Store.save(data);
    paintAvatar($('#profileAvatar'));
    renderProfileButton();
    toast('头像已更新');
  } catch (err) {
    toast('这张图片无法使用，换一张试试');
  } finally {
    URL.revokeObjectURL(url);
  }
});

$('#profileMusic').addEventListener('click', () => { closeProfile(); toggleMusicPanel(true); });

/* ---------- 57. 数据备份 ----------
   导出：手账数据 + 上传的背景图片 + 自己的贴纸，打包成一个 .json 文件下载。
   导入：读回这个文件，替换现在的全部内容，然后刷新页面。 */
$('#backupExport').addEventListener('click', async () => {
  let images = [], stickers = [];
  try { images = await ImageDB.all(); stickers = await ImageDB.allStickers(); } catch (e) { /* 没有 IndexedDB 就只备份手账 */ }
  const backup = { app: 'little-days', version: 1, exportedAt: new Date().toISOString(), data, images, stickers };
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `little-days-备份-${dayKey(Date.now())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`已导出备份：${data.journals.length} 本手账、${images.length} 张背景、${stickers.length} 张自己的贴纸`);
});

$('#backupImport').addEventListener('click', () => $('#backupFile').click());
$('#backupFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch (err) { toast('这个文件读不出来，请选择“导出备份”得到的 .json 文件'); return; }
  if (backup?.app !== 'little-days' || !Array.isArray(backup.data?.journals) || !backup.data.journals.length) {
    toast('这不是 Little Days 的备份文件'); return;
  }
  const ok = await confirmDialog({
    title: '用备份替换现在的内容？',
    text: `备份里有 ${backup.data.journals.length} 本手账（导出于 ${String(backup.exportedAt || '').slice(0, 10)}）。导入后，现在这个浏览器里的手账会被备份替换，建议先把现在的内容也导出一份。`,
    okText: '导入并替换',
  });
  if (!ok) return;
  try {
    for (const rec of backup.images || []) await ImageDB.put(rec);
    for (const rec of backup.stickers || []) await ImageDB.putSticker(rec);
  } catch (err) { /* 图片恢复失败不影响手账本身 */ }
  if (!Store.save(backup.data)) return;
  toast('导入成功，正在刷新…');
  setTimeout(() => location.reload(), 600);
});

renderProfileButton();

/* ---------- 启动（放在最后：上面所有函数和常量都准备好之后再渲染） ---------- */
appReady = true;
renderAll();

/* 生僻字的字体分片表有一百多条，等页面开好再读，不拖慢第一次打开；
   读进来以后，页面上真的出现了哪些字，浏览器才去下载对应的那一片。 */
window.addEventListener('load', () => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'css/ld-fonts-more.css';
  link.onload = () => {
    ldRanges = [...document.fonts].filter((f) => f.family.includes('LD Specimen'))
      .flatMap((f) => f.unicodeRange.split(',').map((x) => x.trim().slice(2).split('-').map((h) => parseInt(h, 16))))
      .map(([a, b]) => [a, b ?? a]);
    document.querySelectorAll('.user-text').forEach(fitUserFont);
  };
  document.head.appendChild(link);
});
