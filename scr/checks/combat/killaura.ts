import { Player, system, Entity, ItemStack } from "@minecraft/server";
import { ACConfig, ACPlayer } from "../../data/type.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { executePunishment } from "../../util/punishment.js";

export function checkKillauraMHit(data: ACPlayer, player: Player, target: Entity, cfg: ACConfig, weapon: ItemStack | undefined): void {
    if (cfg.Killaura.enabled && !PermissionManager.shouldSkipDetection(player, DetectionType.Killaura)) {
        const nowTick = system.currentTick;
        if (data.killauraMultiHitTick !== nowTick) {
            data.killauraMultiHitTick = nowTick;
            data.killauraMultiEntities = [];
        }

        if (!data.killauraMultiEntities.includes(target.id)) {
            data.killauraMultiEntities.push(target.id);
        }
        data.killauraIgnoreHit = weapon?.typeId == "minecraft:mace" || weapon?.typeId == "minecraft:trident"
        const multiHitLimit = cfg.Killaura.multiHitThreshold ?? 2;
        if (data.killauraMultiEntities.length >= multiHitLimit && !data.killauraIgnoreHit) {
            executePunishment({
                player,
                detection: "Killaura/MultiHit",
                punishment: cfg.Killaura.multiHit.type,
                freezeTicks: cfg.Killaura.freezeTicks,
                tempkickSeconds: cfg.Killaura.multiHit.seconds,
                reason: `[ Multi-Hit: ${data.killauraMultiEntities.length} entities ]`,
                broadcast: false,
            });
            data.killauraMultiEntities = [];
        }
    }
}