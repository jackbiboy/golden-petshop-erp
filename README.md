# 🐾 Golden Petshop ERP & POS

[![CI — Golden Petshop ERP & POS](https://github.com/jackbiboy/golden-petshop-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/jackbiboy/golden-petshop-erp/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19%20%2B%20Vite-61DAFB?logo=react&logoColor=black)
![Prisma](https://img.shields.io/badge/Prisma-v6-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Socket.io](https://img.shields.io/badge/Socket.io-Real--time-010101?logo=socketdotio&logoColor=white)

Hệ thống quản trị vận hành toàn diện (**Multi-branch ERP & POS**) thiết kế chuyên biệt cho chuỗi cửa hàng **Petshop – Spa Grooming – Pet Hotel**, tập trung vào tính toàn vẹn dữ liệu tài chính, kiểm soát tồn kho cận date (FEFO) và đồng bộ trạng thái thời gian thực theo từng chi nhánh (`GP-Q1`, `GP-Q7`).

---

## ✨ Tính năng & Điểm nhấn Kiến trúc (Engineering Highlights)

| Phân hệ                       | Nghiệp vụ & Giải pháp Kỹ thuật                                                                                                                                                                                          |
| :---------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **🛒 POS & VietQR**           | Bán hàng đa phương thức (`CASH`, `VIETQR`, `BANK_TRANSFER`, `MPOS`), tự động tạo QR động, xác nhận webhook bất đồng bộ và bắn **Socket.io** về đúng chi nhánh (`branch:<branchCode>`).                                  |
| **📦 Kho FEFO & Xả bao**      | Xuất kho ưu tiên lô sắp hết hạn (**FEFO**), cảnh báo tồn cận date ≤ 45 ngày; nghiệp vụ **Xả bao (Break-bulk)** chuyển đổi từ bao lớn sang túi chiết (`CHIET-...`) nằm gọn trong `prisma.$transaction`.                  |
| **✂️ Spa – Grooming**         | Bảng giá linh hoạt theo **cân nặng & loài thú cưng**, kiểm tra trùng slot khung giờ, Kanban tiến trình 1 chạm (`BOOKED → CHECKED_IN → IN_PROGRESS → COMPLETED → PAID`), thu QR cọc & đẩy thanh toán sang POS.           |
| **🏨 Pet Hotel**              | Sơ đồ chuồng trực quan (**Trống / Đang ở / Sắp Check-out / Đặt trước**), khóa chống trùng lịch trong transaction, ghi nhật ký chăm sóc hằng ngày (`HotelCareLog`), Check-out tự động tính số đêm trừ tiền cọc.          |
| **💛 CRM 360° & Multi-pet**   | Hồ sơ khách + nhiều thú cưng, gắn nhãn hành vi 1 chạm, tạo nhanh Khách & Bé ngay trong modal đặt dịch vụ. **Service Guard**: chặn xóa bé đang gửi/có lịch sử, khóa đổi tên khi đang lưu trú & ghi `AuditLog`.           |
| **🕒 Chấm công & Bảng lương** | Check-in/out 1 chạm xác thực **Wi-Fi Public IP** + **khóa thiết bị (`trustedDeviceId`)** chống điểm danh hộ, chống double-click 3s; tổng hợp công **First-In / Last-Out** ca `07:00–16:00 (±15p)` & xuất CSV UTF-8 BOM. |
| **🔐 RBAC & Bảo mật**         | Xác thực **HttpOnly Cookie**, ẩn trường `costPrice` và lợi nhuận gộp **từ tầng Backend API** đối với tài khoản `STAFF`.                                                                                                 |

---

## 🏗️ Kiến trúc Hệ thống (System Architecture)

```mermaid
flowchart TB
    subgraph Client ["Frontend (apps/web · React + Vite + Tailwind v4)"]
        UI[POS · Spa · Hotel · Inventory · CRM · Reports]
        SC[SocketContext · Room branch:code]
    end

    subgraph Server ["Backend (apps/api · Express + TypeScript + Zod v4)"]
        AUTH[HttpOnly Cookie Auth + RBAC Guard]
        API[REST Modules: pos / products / customers / spa / hotel / attendance / reports]
        IO[Socket.io Server · Branch Rooms]
        WH[VietQR Webhook & AuditLog]
    end

    subgraph DB ["Database"]
        PG[(PostgreSQL + Prisma v6 ORM)]
    end

    UI -->|Axios credentials:true| AUTH
    AUTH --> API
    API -->|"$transaction / FEFO / Overlap Lock"| PG
    API -->|Emit Real-time Events| IO
    WH -->|pos:payment_success| IO
    IO -->|WebSocket| SC
```

## 🌐 Live Demo & Tài khoản trải nghiệm

- **Web App (Vercel):** `https://<your-app>.vercel.app` _(đang cập nhật)_
- **API Healthcheck (Render):** `https://<your-api>.onrender.com/api/health`

| Vai trò        | Tài khoản    | Mật khẩu | Phạm vi quyền hạn                                                    |
| :------------- | :----------- | :------- | :------------------------------------------------------------------- |
| **Admin**      | `admin`      | `123456` | Toàn quyền hệ thống, xem giá vốn & lợi nhuận, quản trị dịch vụ/phòng |
| **Manager Q1** | `manager_q1` | `123456` | Quản lý chi nhánh GP-Q1, sửa bảng giá Spa/Hotel, báo cáo doanh thu   |
| **Staff Q1**   | `staff_q1`   | `123456` | POS, CRM, Spa, Hotel, Chấm công (ẩn giá vốn & lợi nhuận gộp)         |

## 📸 Ảnh chụp màn hình (Screenshots)

|            POS Bán hàng & VietQR             |              CRM & Bảo vệ Thú cưng              |
| :------------------------------------------: | :---------------------------------------------: |
| ![POS](./docs/screenshots/01-pos-retail.png) | ![CRM](./docs/screenshots/02-crm-pet-guard.png) |

|             Spa Kanban & In nhiệt 80mm             |              Sơ đồ phòng Pet Hotel              |
| :------------------------------------------------: | :---------------------------------------------: |
| ![Spa](./docs/screenshots/03-spa-kanban-print.png) | ![Hotel](./docs/screenshots/04-hotel-rooms.png) |

|           Báo cáo Doanh thu & Lợi nhuận            |                  Chấm công & Bảng lương                  |
| :------------------------------------------------: | :------------------------------------------------------: |
| ![Reports](./docs/screenshots/05-reports-rbac.png) | ![Attendance](./docs/screenshots/06-attendance-wifi.png) |
