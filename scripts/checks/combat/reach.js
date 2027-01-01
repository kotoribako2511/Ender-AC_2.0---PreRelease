import { GameMode } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { TPSCalculator, MathUtils } from "../../util/util.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { punishKind } from "../../util/punishment.js";
export function checkReachBreak(ev) {
    const cfg = currentConfig.Reach;
    if (!cfg.enabled)
        return;
    const { player, block } = ev;
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Reach))
        return;
    const dist = MathUtils.getBlockDistance(player.getHeadLocation(), block.location);
    const isCreative = player.getGameMode() === GameMode.Creative;
    const rawLimit = isCreative ? cfg.creative_breakThreshold : cfg.breakThreshold;
    const limit = TPSCalculator.scaleMultiplyFor(player, rawLimit);
    if (!ev.cancel && dist > limit) {
        punishKind({
            player,
            label: "Reach/Break",
            cfg,
            kind: "break",
            reason: `( value: ${dist.toFixed(2)} )`,
            broadcast: false,
        });
        ev.cancel = true;
    }
}
export function checkReachPlace(player, blockLoc) {
    const cfg = currentConfig.Reach;
    if (!cfg.enabled)
        return;
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Reach))
        return;
    const dist = MathUtils.getBlockDistance(player.getHeadLocation(), blockLoc);
    const isCreative = player.getGameMode() === GameMode.Creative;
    const rawLimit = isCreative ? cfg.creative_placeThreshold : cfg.placeThreshold;
    if (!rawLimit)
        return;
    const limit = TPSCalculator.scaleMultiplyFor(player, rawLimit);
    if (dist > limit) {
        punishKind({
            player,
            label: "Reach/Place",
            cfg,
            kind: "place",
            reason: `( value: ${dist.toFixed(2)} )`,
            broadcast: false,
        });
    }
}
export function checkReachHit(data, player, target, cfg) {
    if (cfg.Reach.enabled && !PermissionManager.shouldSkipDetection(player, DetectionType.Reach) && target.typeId !== "minecraft:enderman") {
        const eye = player.getHeadLocation();
        const dist = MathUtils.getEntityDistance(eye, target);
        const isCreative = player.getGameMode() === GameMode.Creative;
        const rawLimit = isCreative ? cfg.Reach.creative_hitThreshold : cfg.Reach.hitThreshold;
        const limit = TPSCalculator.scaleMultiplyFor(player, rawLimit);
        if (dist > limit) {
            punishKind({
                player,
                label: "Reach/Hit",
                cfg: cfg.Reach,
                kind: "hit",
                reason: `( value: ${dist.toFixed(2)} ) (Entity: "${target.typeId}")`,
                broadcast: false,
            });
        }
    }
}
