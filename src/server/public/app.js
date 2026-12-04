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
  for (const c of cars) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.plate + (c.name ? ` (${c.name})` : '');
    carSel.appendChild(o);
  }
  const drvSel = document.getElementById('driverId');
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
      <td>${r.car || '—'}</td>
      <td>${r.driver || '—'}</td>
      <td class="num">${fmt(r.xanh)}</td>
      <td class="num">${fmt(r.ngoai)}</td>
      <td class="num">${fmt(r.vetc)}</td>
      <td class="num">${r.chuyen ?? '—'}</td>
      <td class="num">${fmt(r.tong)}</td>
      <td class="num">${fmt(r.ck)}</td>
      <td class="num">${fmt(r.mdx)}</td>
      <td><span class="badge ${st.cls}" title="${r.note || ''}">${st.text}</span></td>`;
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

(async function init() {
  await loadFilters();
  await load();
})();
