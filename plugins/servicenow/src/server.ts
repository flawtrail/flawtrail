import { tracker } from "../../shared/src/tracker.ts";
import { serviceNow } from "./servicenow.ts";

export default tracker(serviceNow);
