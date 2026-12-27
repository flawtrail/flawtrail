import { tracker } from "../../shared/src/tracker.ts";
import { azure } from "./azure.ts";

export default tracker(azure);
