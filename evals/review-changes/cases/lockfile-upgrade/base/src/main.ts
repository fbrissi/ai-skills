import { createLog } from "@tidemark/log";
import { every } from "@tidemark/ticker";

import { importChanges } from "./importChanges.ts";
import { positions, stock, supplier } from "./services.ts";

const log = createLog("stock-import");

every({ minutes: 15 }, () => importChanges({ supplier, stock, positions, log }));
