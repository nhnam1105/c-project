// Xuất báo cáo ra file Excel (.xlsx) tái tạo đúng workbook mẫu của chủ xe:
// 6 sheet liên kết nhau bằng công thức (Hướng dẫn, Tổng hợp, Danh mục xe,
// Tổng kết lái xe, Lệnh hàng ngày, Chi phí sửa chữa).
//
// Dữ liệu từ DB được đổ vào sheet "Lệnh hàng ngày"; các sheet còn lại dùng
// công thức tự tổng hợp — giống hệt file gốc.
//
// Đơn vị: DB lưu nghìn đồng, export nhân 1000 ra VNĐ đầy đủ.
// Ánh xạ: Xanh→DT app (E), Ngoài→khách vẫy (F), VETC→cầu đường không khách (I),
//          Ck→đã chuyển khoản (N), MĐX→thưởng Mùa đông xanh (Q).

import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma.js';
import { listReports, type ReportFilter } from './reportService.js';
import { normalizeReportDate } from '../lib/date.js';

const K = 1000; // hệ số quy đổi nghìn đồng -> VNĐ

// ===== Hằng số style =====
const FONT = 'Arial';
const HEADER_FILL = 'FF1F4E78'; // xanh đậm
const HEADER_FONT = 'FFFFFFFF'; // trắng
const TOTAL_FILL = 'FFDDEBF7'; // xanh nhạt
const INPUT_COLOR = 'FF0000FF'; // chữ xanh dương cho ô nhập
const HILITE_FILL = 'FFFFFF99'; // nền vàng cho ô tỷ lệ
const MONEY_FMT = '#,##0;(#,##0);-';
const PERCENT_FMT = '0%';
const DATE_FMT = 'dd/mm/yyyy';

const MAX_ORDER_ROW = 1001; // khớp vùng công thức file gốc ($...$1001)
const MAX_REPAIR_ROW = 501;
const MAX_CAR = 20; // số dòng xe tối đa trong Danh mục xe (A4:A23)

interface ShiftLabel {
  day: string; // "Ngày"
  night: string; // "Đêm"
}
const SHIFT: ShiftLabel = { day: 'Ngày', night: 'Đêm' };

function headerCell(cell: ExcelJS.Cell) {
  cell.font = { name: FONT, size: 10, bold: true, color: { argb: HEADER_FONT } };
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: HEADER_FILL },
  };
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
}

function baseFont(cell: ExcelJS.Cell, opts: { bold?: boolean; input?: boolean } = {}) {
  cell.font = {
    name: FONT,
    size: 10,
    bold: opts.bold ?? false,
    ...(opts.input ? { color: { argb: INPUT_COLOR } } : {}),
  };
}

// Dữ liệu một ca để đổ vào "Lệnh hàng ngày".
interface OrderRow {
  date: Date;
  plate: string;
  shift: string; // "Ngày" | "Đêm"
  dtApp: number; // E
  khachVay: number; // F
  cauDuongCoKhach: number; // H
  cauDuongKhongKhach: number; // I
  daChuyenKhoan: number; // N
  ghiChu: string; // P
  thuongMDX: number; // Q
  chiPhiRuaXe: number; // T
}

// Danh mục xe: biển số + tài xế ca ngày/đêm.
interface CarCatalog {
  plate: string;
  note: string;
  driverDay: string;
  driverNight: string;
}

export async function buildExcelBuffer(filter: ReportFilter): Promise<Buffer> {
  const reports = await listReports(filter);

  // ----- Chuẩn bị danh mục xe + tài xế theo ca -----
  // Cấu hình ca đang hiệu lực tại ngày cuối của bộ lọc (mặc định: hôm nay).
  const asOf = normalizeReportDate(filter.to ?? new Date());
  const assignments = await prisma.shiftAssignment.findMany({
    where: {
      startDate: { lte: asOf },
      OR: [{ endDate: null }, { endDate: { gte: asOf } }],
    },
    include: { car: true, driver: true },
    orderBy: { startDate: 'asc' },
  });
  const cars = await prisma.car.findMany({ orderBy: { plate: 'asc' } });

  const catalogMap = new Map<string, CarCatalog>();
  for (const c of cars) {
    catalogMap.set(c.plate, {
      plate: c.plate,
      note: c.name ?? '',
      driverDay: '',
      driverNight: '',
    });
  }
  // Gán tài xế theo ca dựa trên cấu hình ca admin đã nhập
  for (const a of assignments) {
    const cat = catalogMap.get(a.car.plate);
    if (!cat) continue;
    const name = a.driver.name;
    if (a.shift === 'EVENING' && !cat.driverNight) cat.driverNight = name;
    else if (a.shift === 'MORNING' && !cat.driverDay) cat.driverDay = name;
    else if (a.shift === 'FULL' && !cat.driverDay) cat.driverDay = name;
  }
  // Bổ sung từ chính các báo cáo: lấy tài xế theo ca thực tế đã báo cáo
  // cho xe đó (khi chưa có cấu hình ca).
  for (const r of reports) {
    const plate = r.car?.plate;
    const name = r.driver?.name;
    if (!plate || !name) continue;
    const cat = catalogMap.get(plate);
    if (!cat) continue;
    if (r.shift === 'EVENING') {
      if (!cat.driverNight) cat.driverNight = name;
    } else if (!cat.driverDay) {
      cat.driverDay = name;
    }
  }
  const catalog = [...catalogMap.values()].slice(0, MAX_CAR);

  // ----- Chuẩn bị các dòng "Lệnh hàng ngày" -----
  const orderRows: OrderRow[] = reports.map((r) => ({
    date: r.reportDate,
    plate: r.car?.plate ?? '',
    shift: r.shift === 'EVENING' ? SHIFT.night : SHIFT.day,
    dtApp: r.xanh * K,
    khachVay: r.ngoai * K,
    cauDuongCoKhach: 0,
    cauDuongKhongKhach: r.vetc * K,
    daChuyenKhoan: r.ck * K,
    ghiChu: [r.chuyen ? `${r.chuyen} chuyến` : '', r.parseNote ?? '']
      .filter(Boolean)
      .join('; '),
    thuongMDX: r.mdx * K,
    chiPhiRuaXe: 0,
  }));

  // ----- Dựng workbook -----
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Driver Cashflow';
  wb.created = new Date();

  buildHuongDan(wb);
  buildTongHop(wb);
  buildDanhMucXe(wb, catalog);
  buildTongKetLaiXe(wb);
  buildLenhHangNgay(wb, orderRows);
  buildChiPhiSuaChua(wb);

  // Đưa "Hướng dẫn" lên đầu, "Lệnh hàng ngày" là sheet active
  wb.worksheets.forEach((ws) => {
    if (ws.name === 'Lệnh hàng ngày') ws.state = 'visible';
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

// ============ Sheet 1: Hướng dẫn ============
function buildHuongDan(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Hướng dẫn');
  ws.getColumn('A').width = 130;
  const lines = [
    'THEO DÕI LỆNH HÀNG NGÀY & CHI PHÍ SỬA CHỮA XE',
    '',
    "1. Sheet 'Danh mục xe': nhập biển số, tài xế ca ngày/ca đêm, và tỷ lệ chủ xe (mặc định 50%).",
    "2. Sheet 'Lệnh hàng ngày': mỗi dòng = 1 ca của 1 xe. Chỉ nhập Ngày, Xe, Ca, doanh thu app, doanh thu khách vẫy, cầu đường, số tiền tài xế thực chuyển. Tài xế và phần chia tự tính.",
    "3. Sheet 'Chi phí sửa chữa': mỗi lần sửa 1 dòng; toàn bộ do chủ xe chịu, tự trừ vào lãi ròng ở sheet Tổng hợp.",
    "4. Sheet 'Tổng hợp': nhập ngày đầu tháng ở ô B2 để xem doanh thu, chi phí sửa chữa, lãi từng xe.",
    "5. Sheet 'Tổng kết lái xe': tiền công từng tài xế trong tháng (theo tháng chọn ở sheet 'Tổng hợp'), dùng để trả công cuối tháng.",
    '6. Thưởng Mùa đông xanh: nhập số thưởng của từng ca vào cột Q (sheet \'Lệnh hàng ngày\'); cột R, S tự chia chủ xe / tài xế theo tỷ lệ ở ô B2 sheet \'Danh mục xe\' (mặc định 50-50).',
    'Quy ước: chữ xanh = ô nhập liệu; chữ đen = công thức (không sửa).',
    "Giả định: doanh thu = số tiền tài xế thu được trên app Green SM trong ca; chia theo tỷ lệ ở 'Danh mục xe'.",
  ];
  lines.forEach((text, i) => {
    const cell = ws.getCell(`A${i + 1}`);
    cell.value = text;
    baseFont(cell, { bold: i === 0 });
    if (i === 0) cell.font = { name: FONT, size: 12, bold: true };
  });
}

// ============ Sheet 2: Tổng hợp ============
function buildTongHop(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Tổng hợp');
  const widths: Record<string, number> = {
    A: 18, B: 10, C: 18, D: 20, E: 18, F: 20, G: 18, J: 22, K: 24, L: 20, M: 20,
  };
  for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = w;

  const title = ws.getCell('A1');
  title.value = 'TỔNG HỢP THEO THÁNG';
  title.font = { name: FONT, size: 12, bold: true };

  ws.getCell('A2').value = 'Ngày đầu tháng:';
  baseFont(ws.getCell('A2'), { bold: true });
  const b2 = ws.getCell('B2');
  b2.value = new Date(Date.UTC(2026, 10, 1));
  b2.numFmt = DATE_FMT;
  baseFont(b2, { input: true });
  const c2 = ws.getCell('C2');
  c2.value = { formula: 'EDATE(B2,1)-1' };
  c2.numFmt = DATE_FMT;
  baseFont(c2);
  ws.getCell('D2').value = '← ngày cuối tháng (tự tính)';
  baseFont(ws.getCell('D2'));

  const headers = [
    'Xe', 'Số ca', 'Doanh thu app', 'Doanh thu khách vẫy',
    'Tổng doanh thu (đã trừ CĐ không khách)', 'Cầu đường không khách',
    'Thu nhập ròng (= Tổng doanh thu)', 'Phần chủ xe', 'Phần tài xế',
    'Cầu đường có khách (khách chịu)', 'Chi phí sửa chữa + rửa xe, vá lốp (chủ xe chịu)',
    'Lãi ròng chủ xe', 'Thưởng Mùa đông xanh (cả xe)', 'Thưởng - phần chủ xe',
    'Lãi ròng chủ xe (đã gồm thưởng)',
  ];
  headers.forEach((h, i) => {
    const cell = ws.getCell(4, i + 1);
    cell.value = h;
    headerCell(cell);
  });

  const L = "'Lệnh hàng ngày'";
  const R = "'Chi phí sửa chữa'";
  const dateCond = `${L}!$A$2:$A$${MAX_ORDER_ROW},">="&$B$2,${L}!$A$2:$A$${MAX_ORDER_ROW},"<="&$C$2`;

  // 10 dòng xe (5..14), lấy biển số từ Danh mục xe A4..A13
  for (let i = 0; i < 10; i++) {
    const row = 5 + i;
    const srcRow = 4 + i; // Danh mục xe
    const f = (formula: string) => ({ formula });
    ws.getCell(`A${row}`).value = f(`IF('Danh mục xe'!A${srcRow}="","",'Danh mục xe'!A${srcRow})`);
    ws.getCell(`B${row}`).value = f(`IF(A${row}="","",COUNTIFS(${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond},${L}!$G$2:$G$${MAX_ORDER_ROW},">0"))`);
    ws.getCell(`C${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$E$2:$E$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`D${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$F$2:$F$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`E${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$G$2:$G$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`F${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$I$2:$I$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`G${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$J$2:$J$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`H${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$K$2:$K$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`I${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$L$2:$L$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`J${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$H$2:$H$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`K${row}`).value = f(`IF(A${row}="","",SUMIFS(${R}!$E$2:$E$${MAX_REPAIR_ROW},${R}!$B$2:$B$${MAX_REPAIR_ROW},A${row},${R}!$A$2:$A$${MAX_REPAIR_ROW},">="&$B$2,${R}!$A$2:$A$${MAX_REPAIR_ROW},"<="&$C$2)+SUMIFS(${L}!$T$2:$T$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`L${row}`).value = f(`IF(A${row}="","",H${row}-K${row})`);
    ws.getCell(`M${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$Q$2:$Q$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`N${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$R$2:$R$${MAX_ORDER_ROW},${L}!$B$2:$B$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`O${row}`).value = f(`IF(A${row}="","",L${row}+N${row})`);
    for (let c = 1; c <= 15; c++) {
      const cell = ws.getCell(row, c);
      baseFont(cell);
      if (c >= 3) cell.numFmt = MONEY_FMT;
    }
  }

  // Dòng TỔNG (15)
  const totalRow = 15;
  ws.getCell(`A${totalRow}`).value = 'TỔNG';
  for (let c = 2; c <= 15; c++) {
    const col = ws.getColumn(c).letter;
    ws.getCell(totalRow, c).value = { formula: `SUM(${col}5:${col}14)` };
    ws.getCell(totalRow, c).numFmt = MONEY_FMT;
  }
  for (let c = 1; c <= 15; c++) {
    const cell = ws.getCell(totalRow, c);
    baseFont(cell, { bold: true });
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } };
  }

  ws.getCell('A17').value =
    "Cách tính: Thu nhập ròng = (doanh thu app + khách vẫy) − cầu đường không khách; chia chủ xe/tài xế theo tỷ lệ ở 'Danh mục xe' (50/50).";
  ws.getCell('A18').value =
    'Lãi ròng chủ xe = Phần chủ xe − chi phí sửa chữa (chủ xe chịu toàn bộ).';
  baseFont(ws.getCell('A17'));
  baseFont(ws.getCell('A18'));
}

// ============ Sheet 3: Danh mục xe ============
function buildDanhMucXe(wb: ExcelJS.Workbook, catalog: CarCatalog[]) {
  const ws = wb.addWorksheet('Danh mục xe');
  ws.getColumn('A').width = 18;
  ws.getColumn('B').width = 34;
  ws.getColumn('C').width = 26;
  ws.getColumn('D').width = 26;

  ws.getCell('A1').value = 'Tỷ lệ chủ xe nhận';
  baseFont(ws.getCell('A1'), { bold: true });
  const b1 = ws.getCell('B1');
  b1.value = 0.5;
  b1.numFmt = PERCENT_FMT;
  b1.font = { name: FONT, size: 10, color: { argb: INPUT_COLOR } };
  b1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HILITE_FILL } };
  ws.getCell('C1').value = '(50-50 = 50%; đổi tại đây nếu thay đổi thỏa thuận)';
  baseFont(ws.getCell('C1'));

  ws.getCell('A2').value = 'Tỷ lệ chủ xe nhận thưởng Mùa đông xanh';
  baseFont(ws.getCell('A2'), { bold: true });
  const b2 = ws.getCell('B2');
  b2.value = 0.5;
  b2.numFmt = PERCENT_FMT;
  b2.font = { name: FONT, size: 10, color: { argb: INPUT_COLOR } };
  b2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HILITE_FILL } };
  ws.getCell('C2').value = '(50-50; đổi tại đây nếu thay đổi)';
  baseFont(ws.getCell('C2'));

  const heads = ['Xe (biển số)', 'Ghi chú xe', 'Tài xế ca ngày (7h-19h)', 'Tài xế ca đêm (19h-7h)'];
  heads.forEach((h, i) => {
    const cell = ws.getCell(3, i + 1);
    cell.value = h;
    headerCell(cell);
  });

  catalog.forEach((car, i) => {
    const row = 4 + i;
    const a = ws.getCell(`A${row}`);
    a.value = car.plate;
    baseFont(a, { input: true });
    const b = ws.getCell(`B${row}`);
    b.value = car.note;
    baseFont(b, { input: true });
    const c = ws.getCell(`C${row}`);
    c.value = car.driverDay;
    baseFont(c, { input: true });
    const d = ws.getCell(`D${row}`);
    d.value = car.driverNight;
    baseFont(d, { input: true });
  });
}

// ============ Sheet 4: Tổng kết lái xe ============
function buildTongKetLaiXe(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Tổng kết lái xe');
  const widths: Record<string, number> = {
    A: 24, B: 12, C: 12, D: 12, E: 18, F: 20, G: 18, H: 20, I: 18, J: 26,
    K: 24, L: 22, M: 20, N: 32, O: 24, P: 24,
  };
  for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = w;

  ws.getCell('A1').value = 'TỔNG KẾT THÁNG CỦA LÁI XE (TRẢ CÔNG CUỐI THÁNG)';
  ws.getCell('A1').font = { name: FONT, size: 12, bold: true };

  ws.getCell('A2').value = 'Từ ngày:';
  ws.getCell('B2').value = { formula: "'Tổng hợp'!B2" };
  ws.getCell('B2').numFmt = DATE_FMT;
  ws.getCell('C2').value = 'Đến ngày (ngày trả công):';
  ws.getCell('D2').value = { formula: "'Tổng hợp'!C2" };
  ws.getCell('D2').numFmt = DATE_FMT;
  ws.getCell('E2').value = "← đổi tháng ở ô B2 của sheet 'Tổng hợp'";
  ['A2', 'B2', 'C2', 'D2', 'E2'].forEach((c) => baseFont(ws.getCell(c)));
  baseFont(ws.getCell('A2'), { bold: true });
  baseFont(ws.getCell('C2'), { bold: true });

  const heads = [
    'Tài xế', 'Số ca ngày', 'Số ca đêm', 'Tổng số ca', 'Doanh thu app',
    'Doanh thu khách vẫy', 'Tổng doanh thu (đã trừ CĐ không khách)',
    'Cầu đường không khách', 'Thu nhập ròng (= Tổng doanh thu)',
    'TIỀN CÔNG PHẢI TRẢ (VNĐ)', 'Phải chuyển khoản cho chủ xe',
    'Đã chuyển khoản thực tế', 'Chưa chuyển (thiếu)',
    'THỰC TRẢ CUỐI THÁNG = Tiền công - Chưa chuyển',
    'Thưởng Mùa đông xanh - phần tài xế', 'THỰC TRẢ CUỐI THÁNG (đã gồm thưởng)',
  ];
  heads.forEach((h, i) => {
    const cell = ws.getCell(4, i + 1);
    cell.value = h;
    headerCell(cell);
  });

  const L = "'Lệnh hàng ngày'";
  const dateCond = `${L}!$A$2:$A$${MAX_ORDER_ROW},">="&$B$2,${L}!$A$2:$A$${MAX_ORDER_ROW},"<="&$D$2`;
  // 20 dòng tài xế (ca ngày C4..C13 rồi ca đêm D4..D13)
  const NUM_DRIVERS = 20;
  for (let i = 0; i < NUM_DRIVERS; i++) {
    const row = 5 + i;
    // nguồn tên: 10 ca ngày trước (C4..C13), rồi 10 ca đêm (D4..D13)
    const src =
      i < 10
        ? `'Danh mục xe'!C${4 + i}`
        : `'Danh mục xe'!D${4 + (i - 10)}`;
    const f = (formula: string) => ({ formula });
    ws.getCell(`A${row}`).value = f(`IF(${src}="","",IF(COUNTIF($A$4:A${row - 1},${src})>0,"",${src}))`);
    ws.getCell(`B${row}`).value = f(`IF(A${row}="","",COUNTIFS(${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${L}!$C$2:$C$${MAX_ORDER_ROW},"Ngày",${dateCond},${L}!$G$2:$G$${MAX_ORDER_ROW},">0"))`);
    ws.getCell(`C${row}`).value = f(`IF(A${row}="","",COUNTIFS(${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${L}!$C$2:$C$${MAX_ORDER_ROW},"Đêm",${dateCond},${L}!$G$2:$G$${MAX_ORDER_ROW},">0"))`);
    ws.getCell(`D${row}`).value = f(`IF(A${row}="","",B${row}+C${row})`);
    ws.getCell(`E${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$E$2:$E$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`F${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$F$2:$F$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`G${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$G$2:$G$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`H${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$I$2:$I$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`I${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$J$2:$J$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`J${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$L$2:$L$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`K${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$M$2:$M$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`L${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$N$2:$N$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`M${row}`).value = f(`IF(A${row}="","",K${row}-L${row})`);
    ws.getCell(`N${row}`).value = f(`IF(A${row}="","",J${row}-M${row})`);
    ws.getCell(`O${row}`).value = f(`IF(A${row}="","",SUMIFS(${L}!$S$2:$S$${MAX_ORDER_ROW},${L}!$D$2:$D$${MAX_ORDER_ROW},A${row},${dateCond}))`);
    ws.getCell(`P${row}`).value = f(`IF(A${row}="","",N${row}+O${row})`);
    for (let c = 1; c <= 16; c++) {
      const cell = ws.getCell(row, c);
      baseFont(cell);
      if (c >= 5) cell.numFmt = MONEY_FMT;
    }
  }

  // Dòng TỔNG
  const totalRow = 5 + NUM_DRIVERS;
  ws.getCell(`A${totalRow}`).value = 'TỔNG';
  for (let c = 2; c <= 16; c++) {
    const col = ws.getColumn(c).letter;
    ws.getCell(totalRow, c).value = { formula: `SUM(${col}5:${col}${totalRow - 1})` };
    ws.getCell(totalRow, c).numFmt = MONEY_FMT;
  }
  for (let c = 1; c <= 16; c++) {
    const cell = ws.getCell(totalRow, c);
    baseFont(cell, { bold: true });
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } };
  }
}

// ============ Sheet 5: Lệnh hàng ngày ============
function buildLenhHangNgay(wb: ExcelJS.Workbook, rows: OrderRow[]) {
  const ws = wb.addWorksheet('Lệnh hàng ngày');
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const widths: Record<string, number> = {
    A: 13, B: 16, C: 9, D: 22, E: 20, F: 20, G: 24, H: 22, I: 20, J: 20,
    K: 18, L: 18, M: 28, N: 22, O: 22, P: 30, Q: 20, R: 20, S: 20, T: 30, U: 30,
  };
  for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = w;

  const heads = [
    'Ngày', 'Xe', 'Ca', 'Tài xế (tự điền)', 'Doanh thu app Green SM (VNĐ)',
    'Doanh thu khách vẫy (VNĐ)', 'Tổng doanh thu = App + Khách vẫy − CĐ không khách (VNĐ)',
    'Cầu đường có khách - khách chịu (VNĐ)', 'Cầu đường không khách (VNĐ)',
    'Thu nhập ròng (= Tổng doanh thu) (VNĐ)', 'Phần chủ xe (VNĐ)', 'Phần tài xế (VNĐ)',
    'Phải chuyển khoản (VNĐ)', 'Tài xế đã chuyển khoản thực tế (VNĐ)',
    'Chưa chuyển = Phải chuyển - Đã chuyển (VNĐ)', 'Ghi chú',
    'Thưởng Mùa đông xanh (VNĐ) - nhập hàng ngày', 'Thưởng - phần chủ xe (VNĐ)',
    'Thưởng - phần tài xế (VNĐ)',
    'Chi phí rửa xe, vá lốp - tài xế ứng/trừ vào chuyển khoản, chủ xe chịu (VNĐ)',
    'Chủ xe thực nhận = Phần chủ xe − CP rửa xe/vá lốp (VNĐ)',
  ];
  heads.forEach((h, i) => {
    const cell = ws.getCell(1, i + 1);
    cell.value = h;
    headerCell(cell);
  });

  rows.forEach((r, i) => {
    const row = 2 + i;
    const f = (formula: string) => ({ formula });

    const a = ws.getCell(`A${row}`);
    a.value = r.date;
    a.numFmt = DATE_FMT;
    baseFont(a, { input: true });

    const b = ws.getCell(`B${row}`);
    b.value = r.plate;
    baseFont(b, { input: true });

    const c = ws.getCell(`C${row}`);
    c.value = r.shift;
    baseFont(c, { input: true });

    // D: tài xế tự tra theo xe + ca
    ws.getCell(`D${row}`).value = f(
      `IF(B${row}="","",IFERROR(IF(C${row}="Đêm",INDEX('Danh mục xe'!$D$4:$D$23,MATCH(B${row},'Danh mục xe'!$A$4:$A$23,0)),INDEX('Danh mục xe'!$C$4:$C$23,MATCH(B${row},'Danh mục xe'!$A$4:$A$23,0))),""))`
    );
    baseFont(ws.getCell(`D${row}`));

    const e = ws.getCell(`E${row}`);
    e.value = r.dtApp;
    const fCell = ws.getCell(`F${row}`);
    fCell.value = r.khachVay;
    const h = ws.getCell(`H${row}`);
    h.value = r.cauDuongCoKhach;
    const iCell = ws.getCell(`I${row}`);
    iCell.value = r.cauDuongKhongKhach;
    const n = ws.getCell(`N${row}`);
    n.value = r.daChuyenKhoan;
    const q = ws.getCell(`Q${row}`);
    q.value = r.thuongMDX;
    const t = ws.getCell(`T${row}`);
    t.value = r.chiPhiRuaXe || null;
    for (const cell of [e, fCell, h, iCell, n, q, t]) {
      baseFont(cell, { input: true });
      cell.numFmt = MONEY_FMT;
    }

    // G, J, K, L, M, O, R, S, U: công thức
    ws.getCell(`G${row}`).value = f(`IF(COUNT(E${row}:F${row})=0,"",SUM(E${row}:F${row})-N(I${row}))`);
    ws.getCell(`J${row}`).value = f(`IF(G${row}="","",G${row})`);
    ws.getCell(`K${row}`).value = f(`IF(J${row}="","",J${row}*'Danh mục xe'!$B$1)`);
    ws.getCell(`L${row}`).value = f(`IF(J${row}="","",J${row}-K${row})`);
    ws.getCell(`M${row}`).value = f(`IF(G${row}="","",N(E${row})+N(F${row})+N(H${row})-N(T${row}))`);
    ws.getCell(`O${row}`).value = f(`IF(M${row}="","",M${row}-N(N${row}))`);
    ws.getCell(`R${row}`).value = f(`IF(N(Q${row})=0,"",Q${row}*'Danh mục xe'!$B$2)`);
    ws.getCell(`S${row}`).value = f(`IF(N(Q${row})=0,"",Q${row}-R${row})`);
    ws.getCell(`U${row}`).value = f(`IF(K${row}="","",K${row}-N(T${row}))`);
    for (const col of ['G', 'J', 'K', 'L', 'M', 'O', 'R', 'S', 'U']) {
      const cell = ws.getCell(`${col}${row}`);
      baseFont(cell);
      cell.numFmt = MONEY_FMT;
    }

    const p = ws.getCell(`P${row}`);
    p.value = r.ghiChu || null;
    baseFont(p, { input: true });
  });
}

// ============ Sheet 6: Chi phí sửa chữa ============
function buildChiPhiSuaChua(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Chi phí sửa chữa');
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const widths: Record<string, number> = { A: 13, B: 16, C: 32, D: 24, E: 18, F: 30 };
  for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = w;

  const heads = ['Ngày', 'Xe', 'Hạng mục sửa chữa', 'Garage / nơi sửa', 'Chi phí (VNĐ)', 'Ghi chú'];
  heads.forEach((h, i) => {
    const cell = ws.getCell(1, i + 1);
    cell.value = h;
    headerCell(cell);
  });
  // Để trống cho người nhập; định dạng cột tiền
  ws.getColumn('E').numFmt = MONEY_FMT;
}
