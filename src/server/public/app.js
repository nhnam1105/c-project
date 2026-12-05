// Logic portal: tải filter, gọi API, render bảng + tổng hợp.

const SHIFT_LABEL = { MORNING: 'Ca sáng', EVENING: 'Ca tối', FULL: 'Cả ngày' };
const STATUS = {
  PARSED: { text: 'OK', cls: 'ok' },
  NEEDS_REVIEW: { text: 'Cần kiểm tra', cls: 'review' },
  PENDING: { text: 'Chờ gán xe/TX', cls: 'pending' },
};

function fmt(n) {
  return (n ?? 0).toLocaleString('vi-VN');
}

// Escape text trước khi chèn vào innerHTML (tên người gửi lấy từ Telegram).
function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

function qs() {
  const params = new URLSearchParams();
  const ids = ['from', 'to', 'carId', 'driverId', 'status'];
  for (const id of ids) {
    const v = document.getElementById(id).value;
    if (v) params.set(id, v);
  }
  return params.toString();
}

async function loadFilters() {
  const [cars, drivers] = await Promise.all([
    fetch('/api/cars').then((r) => r.json()),
    fetch('/api/drivers').then((r) => r.json()),
  ]);
  const carSel = document.getElementById('carId');
  const drvSel = document.getElementById('driverId');
  // Làm mới danh sách (giữ lại mục "Tất cả" đầu tiên).
  carSel.length = 1;
  drvSel.length = 1;
  for (const c of cars) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.plate + (c.name ? ` (${c.name})` : '');
    carSel.appendChild(o);
  }
  for (const d of drivers) {
    const o = document.createElement('option');
    o.value = d.id;
    o.textContent = d.name;
    drvSel.appendChild(o);
  }
}

function renderSummary(t) {
  const el = document.getElementById('summary');
  const cards = [
    { label: 'Tổng doanh thu', value: fmt(t.tong), green: true },
    { label: 'Đã chuyển khoản', value: fmt(t.ck), green: true },
    { label: 'Xanh SM', value: fmt(t.xanh) },
    { label: 'Khách ngoài', value: fmt(t.ngoai) },
    { label: 'VETC', value: fmt(t.vetc) },
    { label: 'MĐX', value: fmt(t.mdx) },
    { label: 'Số chuyến', value: fmt(t.chuyen) },
    { label: 'Số báo cáo', value: fmt(t.count) },
  ];
  el.innerHTML = cards
    .map(
      (c) =>
        `<div class="card ${c.green ? 'green' : ''}"><div class="label">${c.label}</div><div class="value">${c.value}</div></div>`
    )
    .join('');
}

function renderTable(reports, totals) {
  const body = document.getElementById('reportBody');
  const empty = document.getElementById('emptyMsg');
  body.innerHTML = '';

  if (!reports.length) {
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  for (const r of reports) {
    const st = STATUS[r.status] || { text: r.status, cls: '' };
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.date}</td>
      <td>${SHIFT_LABEL[r.shift] || r.shift}</td>
      <td>${esc(r.car) || '—'}</td>
      <td>${esc(r.driver) || '—'}</td>
      <td class="num">${fmt(r.xanh)}</td>
      <td class="num">${fmt(r.ngoai)}</td>
      <td class="num">${fmt(r.vetc)}</td>
      <td class="num">${r.chuyen ?? '—'}</td>
      <td class="num">${fmt(r.tong)}</td>
      <td class="num">${fmt(r.ck)}</td>
      <td class="num">${fmt(r.mdx)}</td>
      <td><span class="badge ${st.cls}" title="${esc(r.note)}">${st.text}</span></td>`;
    body.appendChild(tr);
  }

  const tr = document.createElement('tr');
  tr.className = 'total-row';
  tr.innerHTML = `
    <td colspan="4">TỔNG (${totals.count} báo cáo)</td>
    <td class="num">${fmt(totals.xanh)}</td>
    <td class="num">${fmt(totals.ngoai)}</td>
    <td class="num">${fmt(totals.vetc)}</td>
    <td class="num">${fmt(totals.chuyen)}</td>
    <td class="num">${fmt(totals.tong)}</td>
    <td class="num">${fmt(totals.ck)}</td>
    <td class="num">${fmt(totals.mdx)}</td>
    <td></td>`;
  body.appendChild(tr);
}

async function load() {
  const res = await fetch('/api/reports?' + qs());
  const data = await res.json();
  renderSummary(data.totals);
  renderTable(data.reports, data.totals);
}

document.getElementById('applyBtn').addEventListener('click', load);
document.getElementById('exportBtn').addEventListener('click', () => {
  window.location.href = '/api/export.xlsx?' + qs();
});

// ===== Tab Cấu hình ca (admin nhập tay) =====

const SHIFT_NAMES = { MORNING: 'Ca sáng', EVENING: 'Ca tối', FULL: 'Cả ngày' };

const asg = {
  form: document.getElementById('asgForm'),
  id: document.getElementById('asgId'),
  name: document.getElementById('asgName'),
  plate: document.getElementById('asgPlate'),
  tgId: document.getElementById('asgTgId'),
  shift: document.getElementById('asgShift'),
  start: document.getElementById('asgStart'),
  end: document.getElementById('asgEnd'),
  save: document.getElementById('asgSave'),
  cancel: document.getElementById('asgCancel'),
};

function showConfigMsg(text, isError) {
  const el = document.getElementById('configMsg');
  el.textContent = text;
  el.className = 'msg' + (isError ? ' error' : '');
}

// Ngày hôm nay theo giờ máy (YYYY-MM-DD) để so với ngày cấu hình.
function todayYmd() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function asgStatus(a) {
  const t = todayYmd();
  if (a.startDate > t) return { text: 'Sắp tới', cls: 'review' };
  if (a.endDate && a.endDate < t) return { text: 'Đã kết thúc', cls: '' };
  return { text: 'Đang hiệu lực', cls: 'ok' };
}

async function callApi(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Có lỗi xảy ra');
  return data;
}

function resetAsgForm() {
  asg.form.reset();
  asg.id.value = '';
  asg.save.textContent = 'Thêm';
  asg.cancel.style.display = 'none';
}

function startEdit(a) {
  asg.id.value = a.id;
  asg.name.value = a.driverName;
  asg.plate.value = a.carPlate;
  asg.tgId.value = a.telegramUserId;
  asg.shift.value = a.shift;
  asg.start.value = a.startDate;
  asg.end.value = a.endDate || '';
  asg.save.textContent = 'Lưu';
  asg.cancel.style.display = '';
  showConfigMsg(`Đang sửa cấu hình của ${a.driverName}.`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  asg.name.focus();
}

function textCell(text) {
  const td = document.createElement('td');
  td.textContent = text;
  return td;
}

function buildAsgRow(a) {
  const tr = document.createElement('tr');
  tr.append(textCell(a.driverName), textCell(a.carPlate), textCell(a.telegramUserId));
  tr.append(textCell(SHIFT_NAMES[a.shift] || a.shift));
  tr.append(textCell(a.startDate), textCell(a.endDate || '—'));

  const st = asgStatus(a);
  const statusTd = document.createElement('td');
  const badge = document.createElement('span');
  badge.className = 'badge ' + st.cls;
  badge.textContent = st.text;
  statusTd.append(badge);
  tr.append(statusTd);

  const actions = document.createElement('td');
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Sửa';
  edit.addEventListener('click', () => startEdit(a));
  const del = document.createElement('button');
  del.type = 'button';
  del.textContent = 'Xóa';
  del.style.marginLeft = '6px';
  del.addEventListener('click', async () => {
    const range = `${a.startDate} → ${a.endDate || 'chưa kết thúc'}`;
    if (!confirm(`Xóa cấu hình của ${a.driverName} (xe ${a.carPlate}, ${range})?\nBáo cáo đã ghi không bị đổi.`)) return;
    try {
      await callApi('DELETE', '/api/config/assignments/' + encodeURIComponent(a.id));
      if (asg.id.value === a.id) resetAsgForm();
      showConfigMsg(`Đã xóa cấu hình của ${a.driverName}.`);
      await loadConfig();
    } catch (err) {
      showConfigMsg(err.message, true);
    }
  });
  actions.append(edit, del);
  tr.append(actions);
  return tr;
}

function fillDatalist(id, values) {
  const dl = document.getElementById(id);
  dl.innerHTML = '';
  for (const v of values) {
    const o = document.createElement('option');
    o.value = v;
    dl.append(o);
  }
}

async function loadConfig() {
  const [list, drivers, cars] = await Promise.all([
    callApi('GET', '/api/config/assignments'),
    callApi('GET', '/api/drivers'),
    callApi('GET', '/api/cars'),
  ]);
  fillDatalist('driverList', drivers.map((d) => d.name));
  fillDatalist('carList', cars.map((c) => c.plate));

  const body = document.getElementById('asgBody');
  body.innerHTML = '';
  document.getElementById('asgEmpty').style.display = list.length ? 'none' : 'block';
  for (const a of list) body.append(buildAsgRow(a));
}

asg.cancel.addEventListener('click', () => {
  resetAsgForm();
  showConfigMsg('');
});

asg.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    telegramUserId: asg.tgId.value.trim(),
    driverName: asg.name.value.trim(),
    carPlate: asg.plate.value.trim(),
    shift: asg.shift.value,
    startDate: asg.start.value,
    endDate: asg.end.value || null,
  };
  const id = asg.id.value;
  asg.save.disabled = true;
  try {
    const data = id
      ? await callApi('PUT', '/api/config/assignments/' + encodeURIComponent(id), payload)
      : await callApi('POST', '/api/config/assignments', payload);
    showConfigMsg(
      (id ? 'Đã cập nhật' : 'Đã thêm') +
        ` cấu hình của ${payload.driverName}.` +
        (data.backfilled ? ` Đã gán lại ${data.backfilled} báo cáo đang chờ.` : '') +
        (data.skipped ? ` Bỏ qua ${data.skipped} báo cáo bị trùng.` : '')
    );
    resetAsgForm();
    await loadConfig();
    await loadFilters(); // có thể vừa tạo tài xế/xe mới
  } catch (err) {
    showConfigMsg(err.message, true);
  } finally {
    asg.save.disabled = false;
  }
});

for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b === btn);
    document.getElementById('tab-reports').style.display = tab === 'reports' ? '' : 'none';
    document.getElementById('tab-config').style.display = tab === 'config' ? '' : 'none';
    if (tab === 'config') loadConfig().catch((e) => showConfigMsg(e.message, true));
    else load();
  });
}

(async function init() {
  await loadFilters();
  await load();
})();
