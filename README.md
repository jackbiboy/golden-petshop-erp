# 🐾 Golden Petshop — ERP & POS System

Hệ thống quản trị chuỗi cửa hàng thú cưng **Golden Petshop** (Multi-branch ERP & Omnichannel POS), xây dựng theo kiến trúc Fullstack TypeScript Monorepo, tối ưu cho vận hành thực tế tại quầy thu ngân, quản lý kho lô hạn sử dụng (FEFO), chấm công & tính lương tự động, và CRM hồ sơ thú cưng.

---

## ✨ Tính năng nổi bật đã hoàn thiện

### 1. POS Bán hàng Chuyên nghiệp (`/pos`)

- **Multi-tab hóa đơn (`F4`)**: Phục vụ song song nhiều khách tại quầy không bị gián đoạn.
- **Scan mã vạch siêu tốc (`F2`)**: Hỗ trợ tìm kiếm không dấu, SKU, barcode kèm âm thanh phản hồi.
- **4 Phương thức thanh toán**: Tiền mặt (tự tính tiền thừa `F9`), Chuyển khoản, Quẹt thẻ mPOS, và **VietQR Real-time**.
- **VietQR Webhook + Socket.io**: Khi khách quét QR thanh toán thành công, màn hình thu ngân tự động cập nhật trạng thái `PAID` theo thời gian thực theo từng room chi nhánh (`branch:<branchCode>`).
- **In hóa đơn nhiệt 80mm** & tích điểm khách hàng tự động.

### 2. Quản lý Kho FEFO & Xả bao (`/inventory`)

- **Xuất kho theo lô cận date (FEFO - First Expired, First Out)**: Tự động ưu tiên xuất lô có hạn sử dụng gần nhất.
- **Nghiệp vụ Xả bao / Tách lẻ (Break-bulk)**: Tách bao lớn (VD: bao hạt 10kg -> 10 túi 1kg) trong một **Prisma `$transaction`** an toàn, tự động kế thừa `expiryDate` vào mã lô chiết (`CHIET-...`).
- **Bảo mật giá vốn (Field-level RBAC)**: API tự động loại bỏ `costPrice` đối với tài khoản `STAFF`.

### 3. CRM Khách hàng & Hồ sơ Thú cưng (`/customers`)

- **Customer 360°**: Tra cứu nhanh SĐT từ quầy POS (`GET /lookup`), theo dõi điểm tích lũy, tổng chi tiêu (LTV) và lịch sử đơn hàng.
- **Gắn nhãn hành vi 1 chạm (Tags)**: Phân loại nhanh `Khách sỉ`, `Hỏi Spa`, `Hotel`, `Hàng đặt`, `Khiếu nại`, `VIP`...
- **Hồ sơ Đa Thú Cưng (Multi-Pet)**: Lưu giống loài, cân nặng (kg), tiền sử dị ứng/lưu ý tính cách phục vụ Spa & Hotel.
- **Tạo VietQR Thu Cọc nhanh**: Xuất mã QR cọc dịch vụ/đặt hàng kèm ghi nhận `AuditLog`.

### 4. Chấm công Wi-Fi 1 chạm & Bảng lương Tự động (`/attendance`, `/payroll`)

- **Chấm công 1 chạm qua Wi-Fi + Khóa thiết bị (`trustedDeviceId`)**: Không cần quét QR, chống gian lận chấm hộ; chống double-click 3s; tự động xác định `First-In` sớm nhất và `Last-Out` muộn nhất.
- **Quản lý mở khóa thiết bị**: `ADMIN` / `MANAGER` hỗ trợ reset thiết bị khi nhân viên đổi điện thoại.
- **Bảng lương tự động theo tháng**: Áp dụng rule ca `07:00 – 16:00` (ân hạn ±15 phút), tính ngày công thực tế, phút đi trễ/về sớm, tăng ca (`x1.5`) và lương tạm tính từ `baseSalary`.
- **Xuất Excel/CSV chuẩn UTF-8 BOM**: Mở trực tiếp bằng Microsoft Excel không lỗi font tiếng Việt.

### 5. Dashboard Báo cáo & Thống kê (`/dashboard`)

- Theo dõi doanh thu, số đơn, giá trị trung bình đơn, cơ cấu phương thức thanh toán và top sản phẩm bán chạy.
- **Auto-refresh real-time** qua Socket.io khi phát sinh đơn thanh toán mới.
- **Cảnh báo tồn kho cận date FEFO** (≤ 45 ngày).
- **Bảo mật dữ liệu tài chính**: Ẩn hoàn toàn Giá vốn & Lợi nhuận gộp ở cả API lẫn UI đối với `STAFF`.

---

## 🔐 Ma trận Phân quyền (RBAC Matrix)

| Phân hệ / Quyền hạn                 |     ADMIN      |   ACCOUNTANT   |   MANAGER    |     STAFF      |
| :---------------------------------- | :------------: | :------------: | :----------: | :------------: |
| POS Bán hàng & VietQR               |       ✅       |       ✅       |      ✅      |       ✅       |
| Xem Kho & Xả bao FEFO               |       ✅       |       ✅       |      ✅      |       ✅       |
| Xem Giá vốn & Lợi nhuận gộp         |       ✅       |       ✅       |      ✅      | ❌ (Ẩn từ API) |
| CRM Khách hàng & Hồ sơ Thú cưng     |       ✅       |       ✅       |      ✅      |       ✅       |
| Xóa hồ sơ Thú cưng                  |       ✅       |       ❌       |      ✅      |       ❌       |
| Chấm công 1 chạm Wi-Fi              |       ✅       |       ✅       |      ✅      |       ✅       |
| Mở khóa thiết bị chấm công          |       ✅       |       ❌       |      ✅      |       ❌       |
| Bảng công & Tính lương (`/payroll`) | ✅ (Tất cả CN) | ✅ (Tất cả CN) | ✅ (CN mình) |   ❌ (`403`)   |

---

## 🛠️ Tech Stack

- **Backend (`apps/api`)**: Node.js, Express, TypeScript, Prisma v6, PostgreSQL, Zod v4, Socket.io, Helmet, Cookie-based JWT (`HttpOnly`).
- **Frontend (`apps/web`)**: React, Vite, TypeScript, Tailwind CSS v4 (Warm Cream Theme `#FBF7EE` / `#D98218` / `#14532D`), React Router, Axios, Lucide React, Socket.io-client.

---

## 🚀 Hướng dẫn Cài đặt & Chạy Local

### 1. Yêu cầu môi trường

- Node.js >= 20
- PostgreSQL 15+ (hoặc PostgreSQL Portable tại `127.0.0.1:5432`, database `golden_petshop`)

### 2. Cài đặt & Khởi tạo Database

```bash
# Cài dependencies
npm install

# Thiết lập biến môi trường cho apps/api/.env (DATABASE_URL, JWT_SECRET, CORS_ORIGIN...)
cd apps/api
npx prisma migrate dev
npx prisma db seed
```
