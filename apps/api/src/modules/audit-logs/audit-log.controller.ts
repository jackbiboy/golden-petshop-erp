import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { listAuditLogsQuerySchema } from "./audit-log.schema";
import { auditLogService } from "./audit-log.service";

export const auditLogController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const query = listAuditLogsQuerySchema.parse(req.query);
    const data = await auditLogService.listAuditLogs(query);

    res.json({
      success: true,
      data,
    });
  }),
};
