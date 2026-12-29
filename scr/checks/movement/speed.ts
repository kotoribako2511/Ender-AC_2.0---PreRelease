import { Player, system } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { TPSCalculator } from "../../util/util.js";
import { ACPlayer } from "../../data/type.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { executePunishment } from "../../util/punishment.js";
import { addFlag, decayFlag } from "./flags.js";

export function checkSpeedA(
    player: Player,
    data: ACPlayer,
    isGliding: boolean,
    speedSq: number,
    hasSpeed: boolean,
    onIce: boolean,
    isRiding: boolean,
    inBubble: boolean,
    isImmune: boolean
): boolean {
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Speed)) return false;
    const { Speed } = currentConfig;
    if (!Speed.enabled || !data.Lock.Ride || !data.lastLocation) return false;
    if (player.isClimbing || player.isFlying || isGliding) return false;
    if (data.teleport.riptideActive) return false;
    if (isRiding || inBubble || isImmune || onIce || hasSpeed) return false;

    const nowTick = system.currentTick;
    const flag = data.speedAFlag;
    decayFlag(flag, nowTick, Speed.A_flagDecayTicks, Speed.A_flagDecayAmount);

    const scaled = TPSCalculator.scaleMultiplyFor(player, Speed.A_limit);
    if (speedSq <= scaled * scaled) return false;

    const vl = addFlag(flag, nowTick);
    if (vl >= Speed.A_flagThreshold) {
        executePunishment({
            player,
            detection: "Speed/A",
            punishment: Speed.punish.type,
            freezeTicks: Speed.freezeTicks,
            tempkickSeconds: Speed.punish.seconds,
            rollbackLocation: data.lastLocation,
        });
        flag.vl = 0;
        flag.lastFlagTick = 0;
    }
    return true;
}

export function checkSpeedB(
    player: Player,
    data: ACPlayer,
    isGliding: boolean,
    vxzSq: number,
    hasSpeed: boolean,
    onIce: boolean,
    isRiding: boolean,
    inBubble: boolean,
    isImmune: boolean
): void {
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Speed)) return;
    const { Speed } = currentConfig;
    if (!Speed.enabled || !data.Lock.Ride || !data.lastLocation) return;
    if (player.isClimbing || player.isFlying || isGliding) return;
    if (data.teleport.riptideActive) return;
    if (isRiding || inBubble || isImmune || onIce || hasSpeed) return;

    const nowTick = system.currentTick;
    const flag = data.speedBFlag;
    decayFlag(flag, nowTick, Speed.B_flagDecayTicks, Speed.B_flagDecayAmount);

    const scaled = TPSCalculator.scaleMultiplyFor(player, Speed.B_limit);
    if (vxzSq <= scaled * scaled) return;

    const vl = addFlag(flag, nowTick);
    if (vl < Speed.B_flagThreshold) return;

    executePunishment({
        player,
        detection: "Speed/B",
        punishment: Speed.punish.type,
        freezeTicks: Speed.freezeTicks,
        tempkickSeconds: Speed.punish.seconds,
        rollbackLocation: data.lastLocation,
    });
    flag.vl = 0;
    flag.lastFlagTick = 0;
}