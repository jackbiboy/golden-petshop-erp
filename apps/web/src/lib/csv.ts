export type ExportCsvResult =
  | { status: "saved"; method: "picker" | "download"; filename: string }
  | { status: "cancelled"; filename: string };

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<{
    name: string;
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

/**
 * Xuất file CSV chuẩn UTF-8 BOM để mở bằng Microsoft Excel không lỗi tiếng Việt.
 * - Ưu tiên mở hộp thoại "Save As" trên Chrome/Edge Desktop để người dùng chọn thư mục lưu.
 * - Tự động fallback về tải xuống mặc định của trình duyệt nếu không hỗ trợ.
 */
export async function exportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): Promise<ExportCsvResult> {
  const sanitizeFormula = (raw: string): string => {
    if (/^[=+\-@\t\r]/.test(raw) && !/^-\d+(\.\d+)?$/.test(raw.trim())) {
      return `'${raw}`;
    }
    return raw;
  };

  const escapeCell = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return "";
    const str =
      typeof val === "number" ? String(val) : sanitizeFormula(String(val));
    if (
      str.includes(",") ||
      str.includes('"') ||
      str.includes("\n") ||
      str.includes("\r")
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvContent = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ].join("\r\n");

  const blob = new Blob(["\uFEFF" + csvContent], {
    type: "text/csv;charset=utf-8;",
  });

  const picker = (window as SaveFilePickerWindow).showSaveFilePicker;
  if (typeof picker === "function") {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [
          {
            description: "CSV UTF-8 (Microsoft Excel)",
            accept: { "text/csv": [".csv"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        status: "saved",
        method: "picker",
        filename: handle.name || filename,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { status: "cancelled", filename };
      }
      // Nếu mất user gesture (do gọi API lâu) hoặc trình duyệt chặn picker -> fallback tải thẳng
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { status: "saved", method: "download", filename };
}
export interface CsvToastNotifier {
  info: (title: string, description?: string) => void;
  success: (title: string, description?: string) => void;
}

export function notifyCsvExportResult(
  toast: CsvToastNotifier,
  result: ExportCsvResult,
  detailLabel: string,
) {
  if (result.status === "cancelled") {
    toast.info("Đã hủy xuất file CSV");
    return;
  }

  if (result.method === "picker") {
    toast.success(
      `Đã lưu file ${result.filename}`,
      `${detailLabel} — đã lưu vào thư mục bạn chọn.`,
    );
  } else {
    toast.success(
      `Đã tải ${result.filename}`,
      `${detailLabel}. File nằm trong thư mục Tải xuống (Downloads) — nhấn Ctrl+J để mở nhanh.`,
    );
  }
}
