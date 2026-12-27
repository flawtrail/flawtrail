export { LockError } from "./error";
export { newPassphrase } from "./crypt";
export { LOCK_PAUSES, askToUnlock, confirmLock, giveUp, keyOf, lockAgain, newLock, queueLock, type LockJob, type UnlockJob } from "./door";
export { deleteRemovedFiles, lockAway, type Options as LockOptions, type Step } from "./lock";
export { unlockAgain } from "./unlock";
export { lookAfterLocks, whenIdle } from "./watch";
export { lookAfterCleanUps } from "./clean-up";
export { comingUp, type ComingUp } from "./coming-up";
export { TABLES, type Fate } from "./tables";
