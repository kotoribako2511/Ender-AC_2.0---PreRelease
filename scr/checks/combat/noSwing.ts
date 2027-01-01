import { Player, GameMode } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { TPSCalculator } from "../../util/util.js";
import { ACPlayer, PunishmentType } from "../../data/type.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { executePunishment } from "../../util/punishment.js";

export function processNoswingTick(player: Player, data: ACPlayer, now: number): void {
    const noSwing = currentConfig.NoSwing;

    if (noSwing.enabled && !PermissionManager.shouldSkipDetection(player, DetectionType.NoSwing)) {
        const gm = player.getGameMode();
        const ns = data.Noswing;

        if (gm === GameMode.Creative || gm === GameMode.Spectator || data.joinBypass.enable || now < data.teleport.allowedUntilTick) {
            ns.hit_tick = undefined;
            ns.break_tick = undefined;
            ns.place_tick = undefined;
        } else {
            const preWindow = TPSCalculator.scaleTicksFor(player, 10);
            const postWindow = TPSCalculator.scaleTicksFor(player, Math.floor(noSwing.delayMs / 50) + 5);

            const settle = (actionTick: number | undefined, label: string, punishment: PunishmentType, seconds: number): number | undefined => {
                if (actionTick === undefined) return undefined;
                if (now - actionTick < postWindow) return actionTick;
                const st = ns.swing_tick;
                const violated = st === undefined || st < actionTick - preWindow || st > actionTick + postWindow;
                if (violated) {
                    executePunishment({ player, detection: label, punishment, tempkickSeconds: seconds, broadcast: false });
                }
                return undefined;
            };

            ns.hit_tick = settle(ns.hit_tick, "NoSwing/Hit", noSwing.hit.type, noSwing.hit.seconds);
            ns.break_tick = settle(ns.break_tick, "NoSwing/Break", noSwing.break.type, noSwing.break.seconds);
            ns.place_tick = settle(ns.place_tick, "NoSwing/Place", noSwing.place.type, noSwing.place.seconds);
        }
    }
}