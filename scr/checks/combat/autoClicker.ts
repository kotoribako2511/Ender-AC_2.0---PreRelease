import { Player } from "@minecraft/server";
import { ACPlayer } from "../../data/type";
import { currentConfig } from "../../data/config";
import { TPSCalculator } from "../../util/tps";
import { executePunishment } from "../../util/punishment";
import { DetectionType, PermissionManager } from "../../permission";

export function processAutoClickerTick(player: Player, data: ACPlayer, now: number) {
    const cpsCfg = currentConfig.cps;
        if (cpsCfg.enabled && now % Math.max(1, cpsCfg.scanIntervalTick) === 0 && !PermissionManager.shouldSkipDetection(player, DetectionType.CPS)) {
        data.cps = data.cps.filter((t: number) => now - t < 20);
        if (data.cps.length > TPSCalculator.scaleMultiplyFor(player, cpsCfg.cpsThreshold)) {
            executePunishment({
                player,
                detection: "AutoClicker",
                punishment: cpsCfg.punish.type,
                tempkickSeconds: cpsCfg.punish.seconds,
                reason: `cps: ${data.cps.length}`,
                broadcast: false,
            });
        }
    }
}