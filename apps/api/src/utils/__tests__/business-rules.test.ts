import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import {
  calculateRemainingAmount,
  evaluatePetGuard,
  hasHotelDateOverlap,
  resolveSpaPriceByWeight,
} from "../domain-rules";
import {
  allowRoles,
  buildVietQrUrl,
  calculateHotelNights,
  getVnDayRange,
} from "../service-helpers";

describe("Golden Petshop — Core Domain Business Rules", () => {
  describe("1. Spa Pricing Engine (theo cân nặng & loài)", () => {
    const tiers = [
      { species: "ALL", minWeight: 0, maxWeight: 5, price: 150000 },
      { species: "ALL", minWeight: 5.01, maxWeight: 12, price: 220000 },
      { species: "DOG", minWeight: 12.01, maxWeight: 25, price: 320000 },
    ];

    it("tính đúng giá cho bé mèo 4.2kg", () => {
      expect(resolveSpaPriceByWeight(tiers, "CAT", 4.2)).toBe(150000);
    });

    it("tính đúng giá cho Corgi 11.5kg", () => {
      expect(resolveSpaPriceByWeight(tiers, "DOG", 11.5)).toBe(220000);
    });

    it("fallback về mức giá cao nhất nếu vượt ngưỡng cân nặng", () => {
      expect(resolveSpaPriceByWeight(tiers, "DOG", 38)).toBe(320000);
    });
  });

  describe("2. Pet Hotel Booking & Tính đêm VN (+07:00)", () => {
    it("tính đúng số đêm theo ngày lịch Việt Nam, tối thiểu 1 đêm", () => {
      const checkIn = new Date("2026-12-17T09:00:00+07:00");
      const sameDayOut = new Date("2026-12-17T18:00:00+07:00");
      const twoNightsOut = new Date("2026-12-19T14:00:00+07:00");

      expect(calculateHotelNights(checkIn, sameDayOut)).toBe(1);
      expect(calculateHotelNights(checkIn, twoNightsOut)).toBe(2);
    });

    it("phát hiện chính xác trùng lịch phòng", () => {
      const existingIn = new Date("2026-12-17T10:00:00+07:00");
      const existingOut = new Date("2026-12-19T10:00:00+07:00");

      // Đặt gối đầu trùng ngày 18 -> Trùng
      expect(
        hasHotelDateOverlap(
          existingIn,
          existingOut,
          new Date("2026-12-18T09:00:00+07:00"),
          new Date("2026-12-20T09:00:00+07:00"),
        ),
      ).toBe(true);

      // Check-in đúng giờ khách trước Check-out -> Không trùng
      expect(
        hasHotelDateOverlap(
          existingIn,
          existingOut,
          new Date("2026-12-19T10:00:00+07:00"),
          new Date("2026-12-21T10:00:00+07:00"),
        ),
      ).toBe(false);
    });

    it("tính tiền còn lại khi Check-out trừ đúng tiền cọc đã đóng", () => {
      expect(calculateRemainingAmount(700000, 300000, true)).toBe(400000);
      expect(calculateRemainingAmount(700000, 300000, false)).toBe(700000);
      expect(calculateRemainingAmount(200000, 300000, true)).toBe(0);
    });
  });

  describe("3. Bảo vệ Hồ sơ Thú cưng (Pet Service Guard)", () => {
    it("khóa đổi tên và khóa xóa khi bé đang gửi Hotel/Spa", () => {
      const guard = evaluatePetGuard({
        activeSpaCount: 0,
        activeHotelCount: 1,
        totalSpaHistory: 0,
        totalHotelHistory: 1,
      });
      expect(guard.canRename).toBe(false);
      expect(guard.canDelete).toBe(false);
    });

    it("cho phép đổi tên sau khi đã trả khách nhưng vẫn chặn xóa nếu có lịch sử", () => {
      const guard = evaluatePetGuard({
        activeSpaCount: 0,
        activeHotelCount: 0,
        totalSpaHistory: 2,
        totalHotelHistory: 0,
      });
      expect(guard.canRename).toBe(true);
      expect(guard.canDelete).toBe(false);
    });

    it("cho phép xóa khi bé chưa từng phát sinh lịch Spa/Hotel", () => {
      const guard = evaluatePetGuard({
        activeSpaCount: 0,
        activeHotelCount: 0,
        totalSpaHistory: 0,
        totalHotelHistory: 0,
      });
      expect(guard.canRename).toBe(true);
      expect(guard.canDelete).toBe(true);
    });
  });

  describe("4. Helpers: VietQR, Ngày VN & RBAC Middleware", () => {
    it("tạo đúng URL VietQR kèm số tiền và nội dung encode", () => {
      const url = buildVietQrUrl(250000, "COC SPA-001");
      expect(url).toContain("amount=250000");
      expect(url).toContain("addInfo=COC%20SPA-001");
    });

    it("tính đúng đầu ngày và cuối ngày giờ Việt Nam (+07:00)", () => {
      const { start, end, yyyymmdd } = getVnDayRange("2026-12-18");
      expect(yyyymmdd).toBe("20261218");
      expect(end.getTime() - start.getTime()).toBe(86399999);
    });

    it("allowRoles chặn 403 đối với STAFF và cho qua ADMIN/MANAGER", () => {
      const middleware = allowRoles(["ADMIN", "MANAGER"]);
      const next = vi.fn() as NextFunction;
      const json = vi.fn();
      const status = vi.fn().mockReturnValue({ json });
      const res = { status } as unknown as Response;

      middleware({ user: { role: "STAFF" } } as unknown as Request, res, next);
      expect(status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();

      middleware(
        { user: { role: "MANAGER" } } as unknown as Request,
        res,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
    });
  });
});
