import { GameMode, system } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { executePunishment } from "../../util/punishment.js";
import { addFlag, decayFlag } from "../movement/flags.js";
import { TPSCalculator } from "../../util/tps.js";
import { safeCall } from "../../util/safe.js";
const B_GRACE_TICKS = 8;
const MAX_PENDING_STARTS = 4;
function removePending(data, blockX, blockY, blockZ, dimId) {
    const pending = data.nuker.PendingStarts;
    const idx = pending.findIndex(p => p.x === blockX && p.y === blockY && p.z === blockZ && p.dim === dimId);
    if (idx >= 0)
        pending.splice(idx, 1);
}
export function checkNukerBStart(player, data, blockX, blockY, blockZ, dimId) {
    const cfg = currentConfig.Nuker;
    if (!cfg.bEnabled)
        return;
    const gm = player.getGameMode();
    if (gm === GameMode.Creative || gm === GameMode.Spectator)
        return;
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Nuker))
        return;
    const pending = data.nuker.PendingStarts;
    const nowTick = system.currentTick;
    const idx = pending.findIndex(p => p.x === blockX && p.y === blockY && p.z === blockZ && p.dim === dimId);
    if (idx >= 0)
        pending.splice(idx, 1);
    if (pending.length >= MAX_PENDING_STARTS)
        return;
    pending.push({ x: blockX, y: blockY, z: blockZ, dim: dimId, tick: nowTick });
}
export function checkNukerBCancel(player, data, blockX, blockY, blockZ, dimId) {
    removePending(data, blockX, blockY, blockZ, dimId);
}
export function checkNukerBDone(player, data, blockX, blockY, blockZ, dimId) {
    removePending(data, blockX, blockY, blockZ, dimId);
}
export function processNukerBTick(player, data, nowTick) {
    const cfg = currentConfig.Nuker;
    if (!cfg.bEnabled)
        return;
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Nuker))
        return;
    const flag = data.nuker.BFlag;
    decayFlag(flag, nowTick, cfg.bFlagDecayTicks, cfg.bFlagDecayAmount);
    const pending = data.nuker.PendingStarts;
    if (pending.length < 3)
        return;
    const gm = player.getGameMode();
    if (gm === GameMode.Creative || gm === GameMode.Spectator) {
        pending.length = 0;
        return;
    }
    let oldest = pending[0].tick;
    for (let i = 1; i < pending.length; i++) {
        if (pending[i].tick < oldest)
            oldest = pending[i].tick;
    }
    const graceTicks = TPSCalculator.scaleTicksFor(player, B_GRACE_TICKS);
    if (nowTick - oldest < graceTicks)
        return;
    const vl = addFlag(flag, nowTick);
    if (vl >= cfg.bFlagThreshold) {
        safeCall(() => player.addTag("nuker"));
        executePunishment({
            player,
            detection: "Nuker/B - beta",
            punishment: cfg.bPunish.type,
            tempkickSeconds: cfg.bPunish.seconds,
            reason: `[ vl: ${vl}, pending: ${pending.length} ]`,
            broadcast: false,
        });
        flag.vl = 0;
        flag.lastFlagTick = 0;
    }
    pending.length = 0;
}
export function resetNukerBState(data) {
    data.nuker.PendingStarts.length = 0;
}
