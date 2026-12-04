// Kết quả bóc tách một tin nhắn báo cáo của tài xế.
export interface ParsedReport {
  reportDate: Date | null; // ngày (từ dòng "20-11")
  xanh: number;
  ngoai: number;
  vetc: number;
  chuyen: number | null;
  tong: number;
  ck: number;
  mdx: number;

  // Độ tin cậy & cảnh báo
  confident: boolean; // true nếu nhận đủ các trường chính
  warnings: string[]; // cảnh báo (vd: tổng không khớp)
  rawFields: Record<string, string>; // các trường đọc được dạng thô
}

export type ParseSourceType = 'REGEX' | 'AI_TEXT' | 'AI_IMAGE' | 'MANUAL';
