// apps/api/src/modules/reports/reports.routes.ts
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware";
import { reportsService } from "./reports.service";
import { toVnDateKey } from "./reports.helpers";

const router = Router();

const dashboardQuerySchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  branchId: z.string().optional(),
});

const payrollQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  branchId: z.string().optional(),
});

const allowRoles = (roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền truy cập chức năng này",
      });
    }
    next();
  };
};

router.use(requireAuth);

/**
 * GET /api/reports/dashboard
 * Tất cả role đều xem được KPI bán hàng & cảnh báo FEFO,
 * nhưng STAFF bị backend cắt bỏ giá vốn & lợi nhuận gộp.
 */
router.get(
  "/dashboard",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = dashboardQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Tham số truy vấn không hợp lệ (YYYY-MM-DD)",
        });
      }

      const today = new Date();
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(today.getDate() - 6);

      const from = parsed.data.from ?? toVnDateKey(sevenDaysAgo);
      const to = parsed.data.to ?? toVnDateKey(today);

      const user = (req as any).user;
      const data = await reportsService.getDashboard({
        from,
        to,
        branchId: parsed.data.branchId,
        userRole: user.role,
        userBranchId: user.branchId,
      });

      return res.json({
        success: true,
        data,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/reports/payroll
 * Chỉ ADMIN, ACCOUNTANT, MANAGER được truy cập
 */
router.get(
  "/payroll",
  allowRoles(["ADMIN", "ACCOUNTANT", "MANAGER"]),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = payrollQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Tham số tháng phải có định dạng YYYY-MM",
        });
      }

      const defaultMonth = toVnDateKey(new Date()).slice(0, 7);
      const month = parsed.data.month ?? defaultMonth;

      const user = (req as any).user;
      const data = await reportsService.getPayroll({
        month,
        branchId: parsed.data.branchId,
        userRole: user.role,
        userBranchId: user.branchId,
      });

      return res.json({
        success: true,
        data,
      });
    } catch (err) {
      next(err);
    }
  },
);

export const reportsRouter = router;
export default router;
