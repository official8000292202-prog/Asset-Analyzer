import { Router, type IRouter } from "express";
import healthRouter from "./health";
import pdfsRouter from "./pdfs";
import analysisRouter from "./analysis";

const router: IRouter = Router();

router.use(healthRouter);
router.use(pdfsRouter);
router.use(analysisRouter);

export default router;
